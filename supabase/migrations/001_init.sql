-- 國考讀書夥伴：資料庫結構、權限、統計與結算
-- 在 Supabase 後台 SQL Editor 整份貼上執行一次即可。
-- 時區一律以台灣時間（Asia/Taipei）計算；一週從週一開始。

-- ─────────────────────────── 工具函式 ───────────────────────────
create or replace function public.tpe_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Taipei')::date $$;

create or replace function public.week_start_of(d date) returns date
language sql immutable as $$ select date_trunc('week', d)::date $$;  -- ISO 週，週一開始

-- ─────────────────────────── 資料表 ───────────────────────────
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '我',
  subjects text[] not null default '{}',
  exam_name text,
  exam_date date,
  created_at timestamptz not null default now()
);

create table if not exists public.pairs (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid references auth.users(id) on delete cascade,
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  period text not null check (period in ('daily','weekly','monthly')),
  title text not null,
  kind text not null default 'check' check (kind in ('check','count')),
  target numeric,
  unit text,
  weekdays int[] not null default '{1,2,3,4,5,6,7}',  -- 1=週一 … 7=週日，只對每日目標有效
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  day date not null default public.tpe_today(),
  photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 6),  -- 最多 6 張
  subjects text[] not null default '{}',
  hard_tags text[] not null default '{}',
  hard_text text,
  good_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, day)                -- 每人每天一張
);

create table if not exists public.goal_logs (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.goals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  day date not null default public.tpe_today(),
  done boolean not null default false,
  amount numeric not null default 0,
  unique (goal_id, day)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.cards(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  body text not null check (length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

create table if not exists public.reactions (
  card_id uuid not null references public.cards(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  kind text not null check (kind in ('cheer','hug','wow','together')),
  created_at timestamptz not null default now(),
  primary key (card_id, user_id, kind)
);

create table if not exists public.pokes (
  id uuid primary key default gen_random_uuid(),
  from_user uuid not null references auth.users(id) on delete cascade default auth.uid(),
  to_user uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  week_start date not null,
  trend text check (trend in ('up','same','down')),
  trend_note text,
  behind text,
  reason text,
  adjust text,
  question text,
  submitted_at timestamptz,
  unique (user_id, week_start)
);

create table if not exists public.review_replies (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.weekly_reviews(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  body text not null check (length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);

create table if not exists public.bet_settings (
  pair_id uuid primary key references public.pairs(id) on delete cascade,
  enabled boolean not null default false,
  basis text not null default 'goals' check (basis in ('goals','shares')),
  threshold int not null default 70 check (threshold between 0 and 100),
  proposed jsonb,             -- 待對方同意的新規則 {enabled, basis, threshold}
  proposed_by uuid,
  last_change_week date,
  enabled_since date          -- 從這週開始才結算（開啟前的週不算）
);

create table if not exists public.bet_results (
  id uuid primary key default gen_random_uuid(),
  pair_id uuid not null references public.pairs(id) on delete cascade,
  week_start date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  basis text not null,
  threshold int not null,
  rate numeric,
  owes boolean not null,
  cancelled boolean not null default false,  -- 兩人都沒達標，互相抵銷
  paid_at timestamptz,
  unique (pair_id, week_start, user_id)
);

create table if not exists public.ai_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text,
  subject text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.ai_threads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null,
  image_path text,
  saved boolean not null default false,   -- 存到我的錯題
  created_at timestamptz not null default now()
);

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  count int not null default 0,
  primary key (user_id, day)
);

create index if not exists cards_user_day on public.cards(user_id, day);
create index if not exists comments_card on public.comments(card_id, created_at);
create index if not exists goal_logs_user_day on public.goal_logs(user_id, day);
create index if not exists ai_messages_thread on public.ai_messages(thread_id, created_at);

-- ─────────────────────────── 夥伴關係 ───────────────────────────
create or replace function public.my_pair_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from pairs where user_a = auth.uid() or user_b = auth.uid() limit 1
$$;

create or replace function public.partner_id() returns uuid
language sql stable security definer set search_path = public as $$
  select case when user_a = auth.uid() then user_b else user_a end
  from pairs where (user_a = auth.uid() or user_b = auth.uid()) and user_b is not null limit 1
$$;

create or replace function public.create_pair() returns text
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if auth.uid() is null then raise exception '請先登入'; end if;
  select invite_code into v_code from pairs where user_a = auth.uid() or user_b = auth.uid();
  if v_code is not null then return v_code; end if;
  v_code := upper(substr(md5(gen_random_uuid()::text), 1, 6));
  insert into pairs (user_a, invite_code) values (auth.uid(), v_code);
  return v_code;
end $$;

create or replace function public.join_pair(p_code text) returns void
language plpgsql security definer set search_path = public as $$
declare v_pair pairs;
begin
  if auth.uid() is null then raise exception '請先登入'; end if;
  -- 自己先建了邀請碼但還沒人用：改用對方的邀請碼時，把自己那組刪掉
  delete from pairs where user_a = auth.uid() and user_b is null and invite_code <> upper(trim(p_code));
  if exists (select 1 from pairs where user_a = auth.uid() or user_b = auth.uid()) then
    raise exception '你已經有讀書夥伴或邀請碼了';
  end if;
  select * into v_pair from pairs where invite_code = upper(trim(p_code)) for update;
  if v_pair.id is null then raise exception '找不到這個邀請碼'; end if;
  if v_pair.user_b is not null then raise exception '這個邀請碼已經被使用'; end if;
  update pairs set user_b = auth.uid() where id = v_pair.id;
  insert into bet_settings (pair_id) values (v_pair.id) on conflict do nothing;
end $$;

-- 新使用者自動建立個人資料
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)))
  on conflict do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ─────────────────────────── 每週統計 ───────────────────────────
-- 目標達成率：本週每一次「應完成」的每日目標 ＋ 每個每週目標，各算一分（數量型按比例，最多 1 分），取平均。
-- 每月目標不算進每週達成率。
-- 分享率：本週有上傳小卡的天數 ÷ 已經過的天數（結算時為 7）。
create or replace function public.week_stats(p_user uuid, p_week date, p_until date default null)
returns table (goal_rate numeric, goal_count int, share_days int, share_rate numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  v_end date := least(p_week + 6, coalesce(p_until, p_week + 6));
  v_days int := greatest(least(p_week + 6, coalesce(p_until, p_week + 6)) - p_week + 1, 1);
begin
  if auth.uid() is not null and p_user <> auth.uid() and p_user is distinct from public.partner_id() then
    raise exception 'not allowed';
  end if;
  return query
  with days as (
    select d::date as day from generate_series(p_week::timestamp, v_end::timestamp, interval '1 day') d
  ),
  daily_occ as (
    select g.id, g.kind, g.target, dd.day
    from goals g
    join days dd on extract(isodow from dd.day)::int = any (g.weekdays)
    where g.user_id = p_user and g.period = 'daily' and not g.archived
      and dd.day >= (g.created_at at time zone 'Asia/Taipei')::date
  ),
  daily_scores as (
    select case when o.kind = 'check' then (case when coalesce(l.done, false) then 1 else 0 end)::numeric
                else least(coalesce(coalesce(l.amount, 0) / nullif(o.target, 0), 0), 1) end as score
    from daily_occ o
    left join goal_logs l on l.goal_id = o.id and l.day = o.day
  ),
  weekly_scores as (
    select case when g.kind = 'check' then (case when coalesce(bool_or(l.done), false) then 1 else 0 end)::numeric
                else least(coalesce(coalesce(sum(l.amount), 0) / nullif(g.target, 0), 0), 1) end as score
    from goals g
    left join goal_logs l on l.goal_id = g.id and l.day between p_week and p_week + 6
    where g.user_id = p_user and g.period = 'weekly' and not g.archived
      and (g.created_at at time zone 'Asia/Taipei')::date <= p_week + 6
    group by g.id, g.kind, g.target
  ),
  all_scores as (
    select score from daily_scores union all select score from weekly_scores
  ),
  shares as (
    select count(*)::int as n from cards c where c.user_id = p_user and c.day between p_week and p_week + 6
  )
  select
    case when (select count(*) from all_scores) = 0 then null
         else round(100 * (select avg(score) from all_scores), 1) end,
    (select count(*)::int from all_scores),
    (select n from shares),
    round(100.0 * (select n from shares) / v_days, 1);
end $$;

-- ─────────────────────────── 飲料賭約 ───────────────────────────
create or replace function public.settle_pair(p_pair uuid, p_week date) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_pair pairs; v_set bet_settings;
  ra numeric; rb numeric; oa boolean; ob boolean; v_cancel boolean;
begin
  select * into v_pair from pairs where id = p_pair;
  select * into v_set from bet_settings where pair_id = p_pair;
  if v_pair.user_b is null or v_set.pair_id is null or not v_set.enabled then return; end if;
  if v_set.enabled_since is null or p_week < v_set.enabled_since then return; end if;
  if exists (select 1 from bet_results where pair_id = p_pair and week_start = p_week) then return; end if;

  select case when v_set.basis = 'shares' then s.share_rate else s.goal_rate end into ra from week_stats(v_pair.user_a, p_week) s;
  select case when v_set.basis = 'shares' then s.share_rate else s.goal_rate end into rb from week_stats(v_pair.user_b, p_week) s;
  -- 沒有設定任何目標（達成率為空）就不算輸
  oa := ra is not null and ra < v_set.threshold;
  ob := rb is not null and rb < v_set.threshold;
  v_cancel := oa and ob;

  insert into bet_results (pair_id, week_start, user_id, basis, threshold, rate, owes, cancelled)
  values (p_pair, p_week, v_pair.user_a, v_set.basis, v_set.threshold, ra, oa and not v_cancel, v_cancel),
         (p_pair, p_week, v_pair.user_b, v_set.basis, v_set.threshold, rb, ob and not v_cancel, v_cancel);
end $$;

-- 排程用：結算所有配對的某一週
create or replace function public.settle_week(p_week date) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from pairs where user_b is not null loop
    perform public.settle_pair(r.id, p_week);
  end loop;
end $$;

-- 前端打開週回顧時呼叫：補結算自己這組「已經結束」的那幾週（排程沒跑也不會漏）
create or replace function public.settle_my_weeks() returns void
language plpgsql security definer set search_path = public as $$
declare v_pair uuid := public.my_pair_id(); w date;
begin
  if v_pair is null then return; end if;
  for w in select generate_series(week_start_of(tpe_today()) - 28, week_start_of(tpe_today()) - 7, interval '7 day')::date loop
    perform public.settle_pair(v_pair, w);
  end loop;
end $$;

-- 提出新規則（要對方同意才生效）
create or replace function public.propose_bet(p_enabled boolean, p_basis text, p_threshold int) returns void
language plpgsql security definer set search_path = public as $$
declare v_pair uuid := public.my_pair_id();
begin
  if v_pair is null or public.partner_id() is null then raise exception '要先和夥伴配對'; end if;
  if p_basis not in ('goals','shares') or p_threshold not between 0 and 100 then raise exception '規則格式錯誤'; end if;
  insert into bet_settings (pair_id) values (v_pair) on conflict do nothing;
  update bet_settings
     set proposed = jsonb_build_object('enabled', p_enabled, 'basis', p_basis, 'threshold', p_threshold),
         proposed_by = auth.uid()
   where pair_id = v_pair;
end $$;

-- 同意對方提出的規則；一週只能改一次
create or replace function public.answer_bet(p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_set bet_settings;
begin
  select * into v_set from bet_settings where pair_id = public.my_pair_id() for update;
  if v_set.proposed is null then raise exception '目前沒有待確認的規則'; end if;
  if v_set.proposed_by = auth.uid() then raise exception '要由對方同意'; end if;
  if p_accept then
    if v_set.last_change_week = week_start_of(tpe_today()) then raise exception '這週已經改過規則了，下週再改'; end if;
    update bet_settings
       set enabled = (v_set.proposed->>'enabled')::boolean,
           basis = v_set.proposed->>'basis',
           threshold = (v_set.proposed->>'threshold')::int,
           last_change_week = week_start_of(tpe_today()),
           enabled_since = case when (v_set.proposed->>'enabled')::boolean and not v_set.enabled
                                then week_start_of(tpe_today()) else v_set.enabled_since end,
           proposed = null, proposed_by = null
     where pair_id = v_set.pair_id;
  else
    update bet_settings set proposed = null, proposed_by = null where pair_id = v_set.pair_id;
  end if;
end $$;

create or replace function public.mark_bet_paid(p_result uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update bet_results set paid_at = now()
   where id = p_result and pair_id = public.my_pair_id() and owes and paid_at is null;
end $$;

-- ─────────────────────────── AI 用量（只給 Edge Function 用） ───────────────────────────
create or replace function public.bump_ai_usage(p_user uuid, p_limit int) returns int
language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  insert into ai_usage (user_id, day, count) values (p_user, tpe_today(), 1)
  on conflict (user_id, day) do update set count = ai_usage.count + 1
  where ai_usage.count < p_limit
  returning count into v_count;
  return v_count;  -- null 代表已達上限
end $$;

revoke execute on function public.bump_ai_usage(uuid, int) from public, anon, authenticated;
revoke execute on function public.settle_week(date) from public, anon, authenticated;
revoke execute on function public.settle_pair(uuid, date) from public, anon, authenticated;

-- ─────────────────────────── 權限（RLS） ───────────────────────────
alter table public.profiles enable row level security;
alter table public.pairs enable row level security;
alter table public.goals enable row level security;
alter table public.cards enable row level security;
alter table public.goal_logs enable row level security;
alter table public.comments enable row level security;
alter table public.reactions enable row level security;
alter table public.pokes enable row level security;
alter table public.weekly_reviews enable row level security;
alter table public.review_replies enable row level security;
alter table public.bet_settings enable row level security;
alter table public.bet_results enable row level security;
alter table public.ai_threads enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_usage enable row level security;

-- 個人資料：自己和夥伴看得到，只能改自己的
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or id = public.partner_id());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy pairs_read on public.pairs for select to authenticated
  using (user_a = auth.uid() or user_b = auth.uid());

-- 目標：夥伴看得到，只能改自己的
create policy goals_read on public.goals for select to authenticated
  using (user_id = auth.uid() or user_id = public.partner_id());
create policy goals_write on public.goals for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 小卡：夥伴看得到；只能新增／修改「今天」自己的卡（過午夜鎖定）
create policy cards_read on public.cards for select to authenticated
  using (user_id = auth.uid() or user_id = public.partner_id());
create policy cards_insert on public.cards for insert to authenticated
  with check (user_id = auth.uid() and day = public.tpe_today());
create policy cards_update on public.cards for update to authenticated
  using (user_id = auth.uid() and day = public.tpe_today())
  with check (user_id = auth.uid() and day = public.tpe_today());

create policy logs_read on public.goal_logs for select to authenticated
  using (user_id = auth.uid() or user_id = public.partner_id());
create policy logs_insert on public.goal_logs for insert to authenticated
  with check (user_id = auth.uid() and day = public.tpe_today()
              and exists (select 1 from public.goals g where g.id = goal_id and g.user_id = auth.uid()));
create policy logs_update on public.goal_logs for update to authenticated
  using (user_id = auth.uid() and day = public.tpe_today())
  with check (user_id = auth.uid() and day = public.tpe_today());

-- 留言與心情：看得到那張卡的人才能讀寫
create policy comments_read on public.comments for select to authenticated
  using (exists (select 1 from public.cards c where c.id = card_id));
create policy comments_insert on public.comments for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.cards c where c.id = card_id));
create policy comments_delete on public.comments for delete to authenticated
  using (user_id = auth.uid());

create policy reactions_read on public.reactions for select to authenticated
  using (exists (select 1 from public.cards c where c.id = card_id));
create policy reactions_insert on public.reactions for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.cards c where c.id = card_id));
create policy reactions_delete on public.reactions for delete to authenticated
  using (user_id = auth.uid());

create policy pokes_read on public.pokes for select to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());
create policy pokes_insert on public.pokes for insert to authenticated
  with check (from_user = auth.uid() and to_user = public.partner_id());

-- 週結算：自己的隨時看得到；夥伴的要等自己也送出後才看得到
create or replace function public.i_submitted(p_week date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from weekly_reviews
                 where user_id = auth.uid() and week_start = p_week and submitted_at is not null)
$$;

create policy reviews_read on public.weekly_reviews for select to authenticated
  using (
    user_id = auth.uid()
    or (user_id = public.partner_id() and submitted_at is not null and public.i_submitted(week_start))
  );
create policy reviews_insert on public.weekly_reviews for insert to authenticated
  with check (user_id = auth.uid());
create policy reviews_update on public.weekly_reviews for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy replies_read on public.review_replies for select to authenticated
  using (exists (select 1 from public.weekly_reviews r where r.id = review_id));
create policy replies_insert on public.review_replies for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.weekly_reviews r where r.id = review_id));

-- 賭約：配對的兩人看得到；只能透過上面的函式修改
create policy bet_settings_read on public.bet_settings for select to authenticated
  using (pair_id = public.my_pair_id());
create policy bet_results_read on public.bet_results for select to authenticated
  using (pair_id = public.my_pair_id());

-- AI：只有本人看得到；新增由 Edge Function 負責
create policy ai_threads_read on public.ai_threads for select to authenticated
  using (user_id = auth.uid());
create policy ai_threads_delete on public.ai_threads for delete to authenticated
  using (user_id = auth.uid());
create policy ai_threads_update on public.ai_threads for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy ai_messages_read on public.ai_messages for select to authenticated
  using (user_id = auth.uid());
create policy ai_messages_update on public.ai_messages for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy ai_usage_read on public.ai_usage for select to authenticated
  using (user_id = auth.uid());

-- ─────────────────────────── 照片儲存 ───────────────────────────
-- cards：小卡照片，路徑「使用者id/日期.jpg」，自己和夥伴看得到
-- ai：問 AI 的照片，只有自己看得到
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cards', 'cards', false, 5242880, array['image/jpeg','image/png','image/webp']),
       ('ai', 'ai', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy cards_obj_read on storage.objects for select to authenticated
  using (bucket_id = 'cards' and ((storage.foldername(name))[1] = auth.uid()::text
                                  or (storage.foldername(name))[1] = public.partner_id()::text));
create policy cards_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'cards' and (storage.foldername(name))[1] = auth.uid()::text);
create policy cards_obj_update on storage.objects for update to authenticated
  using (bucket_id = 'cards' and (storage.foldername(name))[1] = auth.uid()::text);
create policy cards_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'cards' and (storage.foldername(name))[1] = auth.uid()::text);

create policy ai_obj_read on storage.objects for select to authenticated
  using (bucket_id = 'ai' and (storage.foldername(name))[1] = auth.uid()::text);
create policy ai_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'ai' and (storage.foldername(name))[1] = auth.uid()::text);

-- ─────────────────────────── 每週自動結算（週日 23:59 台灣時間 = 15:59 UTC） ───────────────────────────
-- 需要先在 Supabase 後台 Database → Extensions 開啟 pg_cron。
-- 沒開也沒關係：打開「週回顧」頁時會自動補結算。
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'settle-weekly-bets';
    perform cron.schedule('settle-weekly-bets', '59 15 * * 0',
      $job$ select public.settle_week(public.week_start_of(public.tpe_today())) $job$);
  end if;
end $$;
