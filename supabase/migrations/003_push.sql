-- 推播通知：在 SQL Editor 執行一次。
-- 執行前請先在 Database → Extensions 開啟 pg_cron 和 pg_net。
-- ⚠️ 執行前，把最下面的「你的排程密碼」換成你自己產生的一串亂碼（和 Edge Function 的 CRON_SECRET 一樣）。

-- ───── 通知偏好（每個人自己設定） ─────
alter table public.profiles
  add column if not exists notify_poke boolean not null default true,
  add column if not exists notify_comment boolean not null default true,
  add column if not exists notify_reaction boolean not null default true,
  add column if not exists notify_daily boolean not null default true,
  add column if not exists notify_weekly boolean not null default true,
  add column if not exists remind_hour int not null default 22;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_remind_hour_range') then
    alter table public.profiles add constraint profiles_remind_hour_range check (remind_hour between 0 and 23);
  end if;
end $$;

-- ───── 每支手機／瀏覽器的推播訂閱 ─────
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user on public.push_subscriptions(user_id);

alter table public.push_subscriptions enable row level security;
drop policy if exists push_read on public.push_subscriptions;
drop policy if exists push_delete on public.push_subscriptions;
create policy push_read on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy push_delete on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());

-- 儲存訂閱：同一支手機換帳號登入時，改綁到目前的帳號
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception '請先登入'; end if;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_ua, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now();
end $$;

-- 讓 Edge Function（service role）可以結算
grant execute on function public.settle_week(date) to service_role;
grant execute on function public.settle_pair(uuid, date) to service_role;

-- ───── 排程用的設定（只有資料庫內部讀得到） ─────
create table if not exists public.app_config (key text primary key, value text not null);
alter table public.app_config enable row level security;   -- 沒有任何 policy：網頁讀不到
revoke all on public.app_config from anon, authenticated;

insert into public.app_config (key, value) values
  ('push_url', 'https://aptnlfhevukpglvcnnaf.supabase.co/functions/v1/send-push'),
  ('cron_secret', '你的排程密碼')
on conflict (key) do update set value = excluded.value;

-- 每小時整點呼叫 send-push：每晚提醒、週日 20:00 提醒寫週回顧、週一 09:00 公布飲料賭約
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_extension where extname = 'pg_net') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'push-hourly';
    perform cron.schedule('push-hourly', '0 * * * *', $job$
      select net.http_post(
        url := (select value from public.app_config where key = 'push_url'),
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-cron-secret', (select value from public.app_config where key = 'cron_secret')),
        body := '{"type":"cron"}'::jsonb,
        timeout_milliseconds := 30000   -- 函式冷啟動要約 6 秒，預設 5 秒會逾時
      )
    $job$);
  else
    raise notice '還沒開啟 pg_cron 或 pg_net，每晚提醒不會自動發送；開啟後再執行一次這份 SQL';
  end if;
end $$;
