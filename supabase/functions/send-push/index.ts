// 推播通知
// ⚠️ 部署後要把這個函式的「Verify JWT」關掉（排程呼叫時沒有登入憑證）；
//    一般事件會在程式裡自己檢查登入，排程則用 CRON_SECRET 檢查。
//
// 需要的 Secrets：
//   VAPID_PUBLIC_KEY、VAPID_PRIVATE_KEY  推播金鑰（npx web-push generate-vapid-keys 產生）
//   VAPID_SUBJECT                         mailto:你的信箱
//   CRON_SECRET                           和 003_push.sql 裡的「排程密碼」一樣
//
// 呼叫方式（POST JSON）：
//   { type: "vapid" }                               → 回傳公開金鑰（網頁訂閱用）
//   { type: "event", kind: "poke" }                 → 戳一下
//   { type: "event", kind: "comment", card_id }     → 留言
//   { type: "event", kind: "reaction", card_id, reaction }
//   { type: "event", kind: "review" }               → 送出週結算
//   { type: "event", kind: "leave", day, count }    → 請假（通知夥伴）
//   { type: "event", kind: "test" }                 → 傳一則測試通知給自己
//   { type: "cron" }（header x-cron-secret）       → 每小時排程

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com";
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const REACTION_TEXT: Record<string, string> = {
  cheer: "💪 加油", hug: "🫂 抱抱", wow: "🤩 太強了", together: "🔥 一起撐",
};

type Profile = {
  id: string; display_name: string; notify_poke: boolean; notify_comment: boolean;
  notify_reaction: boolean; notify_daily: boolean; notify_weekly: boolean; remind_hour: number;
};
type Message = { title: string; body: string; url?: string; tag?: string };

// 台灣時間
function taipeiNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false, weekday: "short",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")) + 1; // 1=週一
  return { date, hour: Number(get("hour")) % 24, dow };
}
function addDays(d: string, n: number) {
  const dt = new Date(d + "T00:00:00Z");
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}
const weekStartOf = (d: string, dow: number) => addDays(d, 1 - dow);

async function sendTo(admin: SupabaseClient, userId: string, msg: Message) {
  const { data: subs } = await admin.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", userId);
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ url: "./#/", ...msg }),
        { TTL: 60 * 60 * 12, urgency: "normal" },
      );
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await admin.from("push_subscriptions").delete().eq("id", s.id); // 訂閱已失效
      else console.error("push failed", code, (e as Error).message);
    }
  }
  return sent;
}

async function partnerOf(admin: SupabaseClient, userId: string) {
  const { data } = await admin.from("pairs").select("user_a,user_b")
    .or(`user_a.eq.${userId},user_b.eq.${userId}`).not("user_b", "is", null).maybeSingle();
  if (!data) return null;
  return data.user_a === userId ? data.user_b : data.user_a;
}

async function profile(admin: SupabaseClient, id: string): Promise<Profile | null> {
  const { data } = await admin.from("profiles").select("*").eq("id", id).maybeSingle();
  return data;
}

const LEAVE_REASON: Record<string, string> = {
  sick: "🤒 生病", work: "💼 加班", family: "🏠 家裡有事", trip: "✈️ 出遊", rest: "😴 休息日", other: "📝 其他",
};

// ───── 使用者觸發的事件 ─────
async function handleEvent(admin: SupabaseClient, userId: string, body: Record<string, string>) {
  const me = await profile(admin, userId);
  const myName = me?.display_name ?? "夥伴";

  if (body.kind === "test") {
    const sent = await sendTo(admin, userId, { title: "🔔 通知開啟成功", body: "之後被戳、收到留言或該打卡時，都會在這裡提醒你", tag: "test" });
    return json({ sent });
  }

  const partnerId = await partnerOf(admin, userId);
  if (!partnerId) return json({ sent: 0, reason: "no partner" });
  const partner = await profile(admin, partnerId);
  if (!partner) return json({ sent: 0 });

  let msg: Message | null = null;

  if (body.kind === "poke" && partner.notify_poke) {
    // 10 分鐘內最多推一次，避免一直戳
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { count } = await admin.from("pokes").select("id", { count: "exact", head: true })
      .eq("from_user", userId).gte("created_at", since);
    if ((count ?? 0) <= 1) msg = { title: `👉 ${myName} 戳了你一下`, body: "今天的小卡還沒上傳喔，拍一張就好！", tag: "poke" };
  }

  if (body.kind === "comment" && partner.notify_comment && body.card_id) {
    const { data: card } = await admin.from("cards").select("id,user_id").eq("id", body.card_id).maybeSingle();
    if (card && (card.user_id === userId || card.user_id === partnerId)) {
      const { data: last } = await admin.from("comments").select("body").eq("card_id", card.id).eq("user_id", userId)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      msg = {
        title: card.user_id === partnerId ? `💬 ${myName} 在你的小卡留言` : `💬 ${myName} 回覆了留言`,
        body: (last?.body ?? "").slice(0, 120),
        url: `./#/card/${card.id}`,
        tag: `comment-${card.id}`,
      };
    }
  }

  if (body.kind === "reaction" && partner.notify_reaction && body.card_id) {
    const { data: card } = await admin.from("cards").select("id,user_id").eq("id", body.card_id).maybeSingle();
    if (card && card.user_id === partnerId) {
      msg = {
        title: `${REACTION_TEXT[body.reaction]?.split(" ")[0] ?? "💛"} ${myName} 送你一個心情`,
        body: `「${REACTION_TEXT[body.reaction]?.split(" ")[1] ?? "加油"}」`,
        url: `./#/card/${card.id}`,
        tag: `reaction-${card.id}`,
      };
    }
  }

  if (body.kind === "leave" && body.day) {
    // 剛剛請的假（從 body.day 開始），從資料庫讀，不相信前端傳來的原因
    const { data: rows } = await admin.from("leaves").select("day,reason,note").eq("user_id", userId)
      .gte("day", body.day).order("day").limit(Math.min(Number(body.count) || 1, 3));
    if (rows?.length) {
      const { date } = taipeiNow();
      const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
      const first = rows[0], last = rows[rows.length - 1];
      const when = first.day === date ? "今天" : first.day === addDays(date, 1) ? "明天" : first.day === addDays(date, -1) ? "昨天" : md(first.day);
      const range = rows.length > 1 ? `${when}起 ${rows.length} 天（到 ${md(last.day)}）` : when;
      const r = LEAVE_REASON[first.reason] ?? "🌴 請假";
      msg = {
        title: `🌴 ${myName} ${range}請假`,
        body: `${r}${first.note ? `：${String(first.note).slice(0, 60)}` : ""}`,
        url: first.day < date ? `./#/?day=${first.day}` : "./#/",
        tag: `leave-${first.day}`,
      };
    }
  }

  if (body.kind === "review" && partner.notify_weekly) {
    msg = { title: `📅 ${myName} 送出這週的週結算了`, body: "你也寫完就能看到彼此的回顧", url: "./#/review", tag: "review" };
  }

  if (!msg) return json({ sent: 0 });
  return json({ sent: await sendTo(admin, partnerId, msg) });
}

// ───── 每小時排程 ─────
async function handleCron(admin: SupabaseClient) {
  const { date, hour, dow } = taipeiNow();
  const ws = weekStartOf(date, dow);
  const log: string[] = [];

  const { data: people } = await admin.from("profiles").select("*");
  const { data: todayCards } = await admin.from("cards").select("user_id").eq("day", date);
  const uploaded = new Set((todayCards ?? []).map((c) => c.user_id));
  const { data: todayLeaves } = await admin.from("leaves").select("user_id").eq("day", date);
  const onLeave = new Set((todayLeaves ?? []).map((l) => l.user_id));
  const nameOf = (id: string) => people?.find((p) => p.id === id)?.display_name ?? "夥伴";

  // 1. 每晚提醒：到了自己設定的時間、今天還沒上傳
  for (const p of (people ?? []) as Profile[]) {
    if (!p.notify_daily || p.remind_hour !== hour || uploaded.has(p.id) || onLeave.has(p.id)) continue;  // 請假的人不提醒
    const partnerId = await partnerOf(admin, p.id);
    const partnerDone = partnerId && uploaded.has(partnerId);
    await sendTo(admin, p.id, {
      title: "⏰ 今天的小卡還沒上傳",
      body: partnerDone ? `${nameOf(partnerId!)} 已經上傳了，換你囉！` : "拍一張今天的筆記或考古題，花不到一分鐘",
      url: "./#/card/edit",
      tag: "daily",
    });
    log.push(`daily → ${p.id}`);
  }

  // 2. 週日 20:00：還沒送出週結算的人
  if (dow === 7 && hour === 20) {
    const { data: done } = await admin.from("weekly_reviews").select("user_id").eq("week_start", ws).not("submitted_at", "is", null);
    const doneSet = new Set((done ?? []).map((r) => r.user_id));
    for (const p of (people ?? []) as Profile[]) {
      if (!p.notify_weekly || doneSet.has(p.id)) continue;
      await sendTo(admin, p.id, { title: "📅 週回顧時間到了", body: "花 5 分鐘回顧這週，順便看看飲料賭約的戰況", url: "./#/review", tag: "weekly" });
      log.push(`weekly → ${p.id}`);
    }
  }

  // 3. 週一 09:00：結算上週並公布飲料賭約
  if (dow === 1 && hour === 9) {
    const lastWeek = addDays(ws, -7);
    await admin.rpc("settle_week", { p_week: lastWeek });
    const { data: results } = await admin.from("bet_results").select("*").eq("week_start", lastWeek);
    const byPair = new Map<string, typeof results>();
    for (const r of results ?? []) byPair.set(r.pair_id, [...(byPair.get(r.pair_id) ?? []), r]);
    for (const rows of byPair.values()) {
      const loser = rows!.find((r) => r.owes);
      for (const r of rows!) {
        const p = people?.find((x) => x.id === r.user_id) as Profile | undefined;
        if (!p?.notify_weekly) continue;
        const body = r.cancelled ? "兩個人都沒達標，這週互相抵銷，這週一起加油！"
          : !loser ? "兩個人都達標，這週不用請客 🎉"
          : loser.user_id === r.user_id ? `你上週 ${Math.round(loser.rate)}%，要請 ${nameOf(rows!.find((x) => x.user_id !== r.user_id)!.user_id)} 喝一杯 🧋`
          : `${nameOf(loser.user_id)} 上週 ${Math.round(loser.rate)}%，等著喝飲料吧 🧋`;
        await sendTo(admin, r.user_id, { title: "🧋 飲料賭約結算", body, url: "./#/review", tag: "bet" });
        log.push(`bet → ${r.user_id}`);
      }
    }
  }

  return json({ ok: true, date, hour, dow, log });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "只接受 POST" }, 405);

  let body: Record<string, string> = {};
  try { body = await req.json(); } catch { /* 空的 body */ }

  if (body.type === "vapid") {
    if (!VAPID_PUBLIC_KEY) return json({ error: "伺服器還沒設定 VAPID_PUBLIC_KEY" }, 500);
    return json({ publicKey: VAPID_PUBLIC_KEY });
  }
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return json({ error: "伺服器還沒設定推播金鑰" }, 500);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  if (body.type === "cron") {
    if (!CRON_SECRET || req.headers.get("x-cron-secret") !== CRON_SECRET) return json({ error: "forbidden" }, 403);
    return await handleCron(admin);
  }

  if (body.type === "event") {
    const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: "請先登入" }, 401);
    return await handleEvent(admin, user.id, body);
  }

  return json({ error: "未知的請求" }, 400);
});
