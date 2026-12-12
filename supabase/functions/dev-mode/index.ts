// 開發人員模式：建立一組只屬於你的測試帳號（測試的我＋測試夥伴），結束時整組刪除。
// 測試帳號不會跟真實的夥伴配對，所以不會打擾到對方。
//
// 需要的 Secret：DEV_PIN（開發人員模式的 PIN）
// 呼叫方式（POST JSON，帶登入憑證）：
//   { action: "enter", pin }        真實帳號 → 清掉舊沙盒、建立新沙盒，回傳「測試的我」的登入憑證
//   { action: "switch", to }        測試帳號 → 切換成 "me" 或 "partner"
//   { action: "exit" }              測試帳號 → 刪除兩個測試帳號和所有測試資料

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const DEV_PIN = Deno.env.get("DEV_PIN") ?? "";
const MAX_FAILS_PER_HOUR = 5;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Sandbox = { owner_id: string; user_a: string; user_b: string };

// 長度不同也花一樣的時間比較，避免被一個字一個字猜
function samePin(a: string, b: string) {
  const enc = new TextEncoder();
  const x = enc.encode(a.padEnd(64, "\0")), y = enc.encode(b.padEnd(64, "\0"));
  let diff = a.length ^ b.length;
  for (let i = 0; i < 64; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

const rand = (n = 6) => crypto.randomUUID().replace(/-/g, "").slice(0, n);

async function loginToken(admin: SupabaseClient, userId: string) {
  const { data: u, error } = await admin.auth.admin.getUserById(userId);
  if (error || !u.user?.email) throw new Error("找不到測試帳號");
  const { data, error: linkErr } = await admin.auth.admin.generateLink({ type: "magiclink", email: u.user.email });
  if (linkErr) throw linkErr;
  return data.properties.hashed_token;
}

async function removeFolder(admin: SupabaseClient, bucket: string, userId: string) {
  for (;;) {
    const { data } = await admin.storage.from(bucket).list(userId, { limit: 1000 });
    if (!data?.length) return;
    await admin.storage.from(bucket).remove(data.map((f) => `${userId}/${f.name}`));
    if (data.length < 1000) return;
  }
}

// 刪除整組測試帳號：照片 → 帳號（小卡、留言、目標、AI 紀錄等都會跟著帳號一起刪掉）
async function wipe(admin: SupabaseClient, sb: Sandbox) {
  for (const id of [sb.user_a, sb.user_b]) {
    await removeFolder(admin, "cards", id);
    await removeFolder(admin, "ai", id);
    await admin.from("push_subscriptions").delete().eq("user_id", id);
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error && !/not found/i.test(error.message)) throw error;
  }
  await admin.from("dev_sandboxes").delete().eq("owner_id", sb.owner_id);
}

async function createSandbox(admin: SupabaseClient, ownerId: string): Promise<Sandbox> {
  const { data: owner } = await admin.from("profiles").select("*").eq("id", ownerId).maybeSingle();
  const tag = rand(8);
  const created: string[] = [];
  try {
    const make = async (who: string, name: string) => {
      const { data, error } = await admin.auth.admin.createUser({
        email: `studymate-dev-${tag}-${who}@example.com`,
        email_confirm: true,
        user_metadata: { display_name: name, dev_owner: ownerId },
      });
      if (error) throw error;
      created.push(data.user.id);
      return data.user.id;
    };
    const a = await make("me", `${owner?.display_name ?? "我"}（測試）`);
    const b = await make("partner", "測試夥伴");

    // 測試的我：沿用你的考科與考試日期；預設關掉每晚提醒，避免半夜被測試帳號吵
    await admin.from("profiles").update({
      subjects: owner?.subjects ?? [], exam_name: owner?.exam_name ?? null, exam_date: owner?.exam_date ?? null,
      notify_daily: false, notify_weekly: false,
    }).eq("id", a);
    await admin.from("profiles").update({
      subjects: ["測試科目A", "測試科目B"], exam_date: owner?.exam_date ?? null,
      notify_daily: false, notify_weekly: false,
    }).eq("id", b);

    const { data: pair, error: pairErr } = await admin.from("pairs")
      .insert({ user_a: a, user_b: b, invite_code: rand(6).toUpperCase() }).select("id").single();
    if (pairErr) throw pairErr;
    await admin.from("bet_settings").insert({ pair_id: pair.id });

    const sb = { owner_id: ownerId, user_a: a, user_b: b };
    const { error: sbErr } = await admin.from("dev_sandboxes").insert(sb);
    if (sbErr) throw sbErr;
    return sb;
  } catch (e) {
    for (const id of created) await admin.auth.admin.deleteUser(id);
    throw e;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "只接受 POST" }, 405);

  const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "請先登入" }, 401);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let body: { action?: string; pin?: string; to?: string } = {};
  try { body = await req.json(); } catch { /* 空的 */ }

  // 呼叫的人是不是測試帳號
  const { data: mySandbox } = await admin.from("dev_sandboxes").select("*")
    .or(`user_a.eq.${user.id},user_b.eq.${user.id}`).maybeSingle();

  try {
    if (body.action === "enter") {
      if (mySandbox) return json({ error: "已經在開發人員模式裡了" }, 400);
      if (!DEV_PIN) return json({ error: "伺服器還沒設定 DEV_PIN" }, 500);

      const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      const { count } = await admin.from("dev_attempts").select("id", { count: "exact", head: true })
        .eq("owner_id", user.id).eq("ok", false).gte("at", since);
      if ((count ?? 0) >= MAX_FAILS_PER_HOUR) return json({ error: "PIN 錯太多次了，一小時後再試" }, 429);

      const ok = samePin(String(body.pin ?? ""), DEV_PIN);
      await admin.from("dev_attempts").insert({ owner_id: user.id, ok });
      if (!ok) return json({ error: `PIN 不正確（一小時內還能試 ${MAX_FAILS_PER_HOUR - (count ?? 0) - 1} 次）` }, 403);

      // 上次沒正常結束的沙盒先清掉，每次都從乾淨的開始
      const { data: old } = await admin.from("dev_sandboxes").select("*").eq("owner_id", user.id).maybeSingle();
      if (old) await wipe(admin, old);

      const sb = await createSandbox(admin, user.id);
      return json({ token_hash: await loginToken(admin, sb.user_a), role: "me" });
    }

    if (body.action === "switch") {
      if (!mySandbox) return json({ error: "不在開發人員模式裡" }, 400);
      const to = body.to === "partner" ? "partner" : "me";
      return json({ token_hash: await loginToken(admin, to === "partner" ? mySandbox.user_b : mySandbox.user_a), role: to });
    }

    if (body.action === "exit") {
      // 測試帳號或真實帳號都可以結束（真實帳號用在「強制離開」後補清）
      const sb = mySandbox ?? (await admin.from("dev_sandboxes").select("*").eq("owner_id", user.id).maybeSingle()).data;
      if (sb) await wipe(admin, sb);
      return json({ ok: true });
    }

    return json({ error: "未知的動作" }, 400);
  } catch (e) {
    console.error("dev-mode error", e);
    return json({ error: "開發人員模式出錯：" + ((e as Error).message ?? e) }, 500);
  }
});
