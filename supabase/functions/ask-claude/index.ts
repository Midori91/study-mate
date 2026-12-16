// 問 AI：把問題（和照片）轉給 Claude API。
// API Key 只存在 Supabase Secrets（ANTHROPIC_API_KEY），不會出現在網頁或 GitHub。
//
// 需要的 Secrets：
//   ANTHROPIC_API_KEY  你的 Claude API Key（必填）
//   CLAUDE_MODEL       要用的模型（選填，預設 claude-sonnet-5-5）
//   AI_DAILY_LIMIT     每人每天可以問幾次（選填，預設 30）
// SUPABASE_URL、SUPABASE_ANON_KEY、SUPABASE_SERVICE_ROLE_KEY 由 Supabase 自動提供。

import { createClient } from "npm:@supabase/supabase-js@2";

const MODEL = Deno.env.get("CLAUDE_MODEL") ?? "claude-sonnet-5-5";
const DAILY_LIMIT = Number(Deno.env.get("AI_DAILY_LIMIT") ?? "30");
const MAX_HISTORY = 20;     // 帶給 Claude 的最近訊息數
const MAX_IMAGES = 3;       // 帶給 Claude 的最近照片數
// Sonnet 5.5 會先「思考」再回答，思考也算在 max_tokens 裡，所以上限要留夠（只收實際用到的）
const MAX_TOKENS = Number(Deno.env.get("AI_MAX_TOKENS") ?? "16000");
const EFFORT = Deno.env.get("AI_EFFORT") ?? "medium";   // low / medium / high：越高想越久、越貴

const SYSTEM_PROMPT = `你是一位台灣國家考試的家教，學生正在準備國考（高普考、特考或專技考試）。
請用繁體中文（台灣用語）回答。
解題時：
1. 先指出這題在考什麼觀念。
2. 分步驟說明推理，必要時提到相關法條、學說、公式或會計準則，但不確定條號時要說明「請再查證條號」，不要編造。
3. 選擇題要說明為什麼對的選項對、其他選項錯在哪。
4. 最後用一兩句話整理「下次看到類似題目要注意什麼」。
如果照片看不清楚，請直接說哪裡看不清楚，請學生重拍。`;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

// 把 Claude API 的錯誤翻成看得懂的中文
const OWNER = Deno.env.get("AI_OWNER_NAME") ?? "";   // 選填：負責儲值的人，例如 Midori
function friendlyError(status: number, err?: { type?: string; message?: string }) {
  const msg = err?.message ?? "";
  const who = OWNER ? `請通知 ${OWNER} ` : "請負責 API 的人";
  if (/credit balance/i.test(msg)) return { error: `AI 額度用完了，${who}到 console.anthropic.com 儲值（這次不算次數）`, code: "credits" };
  if (status === 401 || err?.type === "authentication_error") return { error: `AI 的金鑰無效，${who}檢查 Supabase 裡的 ANTHROPIC_API_KEY`, code: "auth" };
  if (status === 403 || err?.type === "permission_error") return { error: `AI 帳號沒有權限使用這個模型，${who}檢查設定`, code: "permission" };
  if (status === 429 || err?.type === "rate_limit_error") return { error: "AI 現在請求太多，等一分鐘再試（這次不算次數）", code: "rate_limit" };
  if (status === 529 || err?.type === "overloaded_error") return { error: "Claude 目前忙線中，等一下再試（這次不算次數）", code: "overloaded" };
  if (status === 413 || /too large|too long/i.test(msg)) return { error: "照片或對話太長了，開一個新對話再問（這次不算次數）", code: "too_large" };
  return { error: `AI 暫時無法回覆（錯誤 ${status}），稍後再試（這次不算次數）`, code: "other" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "只接受 POST" }, 405);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "伺服器還沒設定 ANTHROPIC_API_KEY" }, 500);

  // 1. 確認是誰在問
  const authHeader = req.headers.get("Authorization") ?? "";
  const userClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return json({ error: "請先登入" }, 401);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // 2. 讀取問題
  let body: { thread_id?: string; text?: string; image_path?: string; subject?: string };
  try { body = await req.json(); } catch { return json({ error: "格式錯誤" }, 400); }
  const text = (body.text ?? "").trim().slice(0, 4000);
  const imagePath = body.image_path ?? null;
  if (!text && !imagePath) return json({ error: "請輸入問題或附上照片" }, 400);
  if (imagePath && !imagePath.startsWith(`${user.id}/`)) return json({ error: "照片路徑不正確" }, 403);

  // 3. 找到或建立對話
  let threadId = body.thread_id ?? null;
  if (threadId) {
    const { data: t } = await admin.from("ai_threads").select("id,user_id").eq("id", threadId).single();
    if (!t || t.user_id !== user.id) return json({ error: "找不到這個對話" }, 404);
  }

  // 4. 每日上限：先檢查，等 Claude 成功回覆才算一次（失敗不扣次數）
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(new Date());
  const { data: usage } = await admin.from("ai_usage").select("count").eq("user_id", user.id).eq("day", today).maybeSingle();
  if ((usage?.count ?? 0) >= DAILY_LIMIT) return json({ error: `今天已經問了 ${DAILY_LIMIT} 次，明天再來吧` }, 429);

  const newThread = !threadId;
  if (!threadId) {
    const { data: t, error } = await admin.from("ai_threads")
      .insert({ user_id: user.id, title: (text || "照片提問").slice(0, 40), subject: body.subject ?? null })
      .select("id").single();
    if (error) return json({ error: error.message }, 500);
    threadId = t.id;
  }

  // 5. 存下這次提問，組出對話歷史
  const { data: question, error: insErr } = await admin.from("ai_messages").insert({
    thread_id: threadId, user_id: user.id, role: "user", content: text || "（請看照片）", image_path: imagePath,
  }).select("id").single();
  if (insErr) return json({ error: insErr.message }, 500);

  // Claude 沒有回覆時：把這次的提問收回（新對話整個刪掉），讓使用者可以直接再問一次
  const undo = async () => {
    if (newThread) await admin.from("ai_threads").delete().eq("id", threadId);
    else await admin.from("ai_messages").delete().eq("id", question.id);
  };

  const { data: history } = await admin.from("ai_messages")
    .select("role,content,image_path,created_at")
    .eq("thread_id", threadId)
    .order("created_at", { ascending: false })
    .limit(MAX_HISTORY);
  const msgs = (history ?? []).reverse();

  // 只附上最近幾張照片，省 token
  const imageIdx = msgs.map((m, i) => (m.image_path ? i : -1)).filter((i) => i >= 0).slice(-MAX_IMAGES);
  const messages = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    const content: unknown[] = [];
    if (m.role === "user" && m.image_path && imageIdx.includes(i)) {
      const { data: file } = await admin.storage.from("ai").download(m.image_path);
      if (file) {
        content.push({
          type: "image",
          source: { type: "base64", media_type: file.type || "image/jpeg", data: toBase64(await file.arrayBuffer()) },
        });
      }
    }
    content.push({ type: "text", text: m.content });
    // Claude 要求 user / assistant 交替；連續同角色就合併
    const last = messages[messages.length - 1] as { role: string; content: unknown[] } | undefined;
    if (last && last.role === m.role) last.content.push(...content);
    else messages.push({ role: m.role, content });
  }
  while (messages.length && (messages[0] as { role: string }).role !== "user") messages.shift();

  // 6. 呼叫 Claude
  let res: Response;
  let data: { content?: { type: string; text?: string }[]; stop_reason?: string; error?: { type?: string; message?: string } };
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      output_config: { effort: EFFORT },
      system: SYSTEM_PROMPT + (body.subject ? `\n這題的科目是：${body.subject}` : ""),
      messages,
    }),
    });
    data = await res.json();
  } catch (e) {
    console.error("Claude API unreachable", e);
    await undo();
    return json({ error: "連不上 AI，請檢查網路後再試一次（這次不算次數）", code: "network" }, 502);
  }
  if (!res.ok) {
    console.error("Claude API error", res.status, data);
    await undo();
    return json(friendlyError(res.status, data?.error), 502);
  }
  const reply = (data.content ?? [])
    .filter((b: { type: string }) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("\n")
    .trim();
  // 只有思考、沒有寫出答案（例如思考把長度上限用完）→ 當成失敗，不扣次數
  if (!reply) {
    console.error("Claude returned no text", data.stop_reason, (data.content ?? []).map((b) => b.type));
    await undo();
    return json({
      error: data.stop_reason === "max_tokens"
        ? "這題 AI 想太久還沒寫完，再送一次試試（這次不算次數）"
        : "AI 這次沒有給出回答，再送一次試試（這次不算次數）",
      code: "empty",
    }, 502);
  }

  // 成功才算一次
  const { data: used } = await admin.rpc("bump_ai_usage", { p_user: user.id, p_limit: DAILY_LIMIT });

  const { data: saved } = await admin.from("ai_messages")
    .insert({ thread_id: threadId, user_id: user.id, role: "assistant", content: reply })
    .select("id,created_at").single();
  await admin.from("ai_threads").update({ updated_at: new Date().toISOString() }).eq("id", threadId);

  return json({ thread_id: threadId, reply, message_id: saved?.id, remaining: DAILY_LIMIT - ((used as number | null) ?? DAILY_LIMIT) });
});
