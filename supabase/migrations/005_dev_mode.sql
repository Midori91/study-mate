-- 開發人員模式：每個真實帳號可以有一組「測試的我＋測試夥伴」沙盒，結束時整組刪除。
-- 這兩張表只有 Edge Function（service role）讀寫得到，網頁讀不到。

create table if not exists public.dev_sandboxes (
  owner_id uuid primary key references auth.users(id) on delete cascade,  -- 真實帳號
  user_a uuid not null,   -- 測試的我
  user_b uuid not null,   -- 測試夥伴
  created_at timestamptz not null default now()
);

create table if not exists public.dev_attempts (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  ok boolean not null,
  at timestamptz not null default now()
);
create index if not exists dev_attempts_owner_at on public.dev_attempts(owner_id, at);

alter table public.dev_sandboxes enable row level security;
alter table public.dev_attempts enable row level security;
revoke all on public.dev_sandboxes from anon, authenticated;
revoke all on public.dev_attempts from anon, authenticated;
