-- 請假：請假的那天不算數
-- ・每人每個月最多 3 天
-- ・不需要夥伴同意，請了就生效（夥伴會收到通知）
-- ・可以請今天、未來 60 天內，或補請「昨天」；已經結算過的那週不能再補
-- ・那天已經上傳小卡就不能請假
-- ・效果：每日目標那天不列入、分享天數的分母扣掉那天、連續天數不會中斷

create table if not exists public.leaves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  day date not null,
  reason text not null default 'rest',
  note text not null default '' check (char_length(note) <= 60),
  created_at timestamptz not null default now(),
  unique (user_id, day)
);
create index if not exists leaves_day_idx on public.leaves (day);

alter table public.leaves enable row level security;
drop policy if exists "leaves: me or partner can read" on public.leaves;
create policy "leaves: me or partner can read" on public.leaves for select to authenticated
  using (user_id = auth.uid() or user_id = public.partner_id());
-- 新增、取消都只能透過下面兩個函式（才會檢查上限和日期）

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'leaves') then
    alter publication supabase_realtime add table public.leaves;
  end if;
end $$;

-- 這週是否已經結算過飲料賭約
create or replace function public.week_settled(p_user uuid, p_day date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from bet_results where user_id = p_user and week_start = week_start_of(p_day));
$$;

create or replace function public.request_leave(p_days date[], p_reason text, p_note text default '')
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_today date := tpe_today();
  d date; m date; v_used int; v_new int;
begin
  if v_me is null then raise exception '請先登入'; end if;
  if p_days is null or cardinality(p_days) = 0 then raise exception '請選擇要請假的日期'; end if;
  if p_reason not in ('sick', 'work', 'family', 'trip', 'rest', 'other') then raise exception '請假原因不正確'; end if;

  foreach d in array p_days loop
    if d < v_today - 1 then raise exception '只能補請昨天，更早的日子不能請假了'; end if;
    if d > v_today + 60 then raise exception '最多只能先請 60 天內的假'; end if;
    if exists (select 1 from cards where user_id = v_me and day = d) then
      raise exception '% 已經上傳小卡了，不用請假', to_char(d, 'FMMM/FMDD');
    end if;
    if week_settled(v_me, d) then
      raise exception '% 那週已經結算了，不能補請', to_char(d, 'FMMM/FMDD');
    end if;
  end loop;

  -- 每個月最多 3 天（已經請過的那天不重複計算）
  for m in select distinct date_trunc('month', x)::date from unnest(p_days) x loop
    select count(*) into v_used from leaves
      where user_id = v_me and date_trunc('month', day) = m;
    select count(distinct x) into v_new from unnest(p_days) x
      where date_trunc('month', x) = m
        and not exists (select 1 from leaves l where l.user_id = v_me and l.day = x);
    if v_used + v_new > 3 then
      raise exception '% 月的請假只剩 % 天（每月最多 3 天）', extract(month from m)::int, greatest(3 - v_used, 0);
    end if;
  end loop;

  insert into leaves (user_id, day, reason, note)
  select v_me, x, p_reason, left(coalesce(p_note, ''), 60) from (select distinct unnest(p_days) as x) s
  on conflict (user_id, day) do update set reason = excluded.reason, note = excluded.note;
  return cardinality(p_days);
end $$;

create or replace function public.cancel_leave(p_day date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_day < tpe_today() - 1 then raise exception '過去的請假不能取消了'; end if;
  if week_settled(auth.uid(), p_day) then raise exception '那週已經結算了，不能取消'; end if;
  delete from leaves where user_id = auth.uid() and day = p_day;
end $$;

revoke all on function public.request_leave(date[], text, text) from public, anon;
revoke all on function public.cancel_leave(date) from public, anon;
grant execute on function public.request_leave(date[], text, text) to authenticated;
grant execute on function public.cancel_leave(date) to authenticated;

-- 週統計：扣掉請假日
-- ・每日目標：請假那天不列入
-- ・分享率：有上傳的天數 ÷（已經過的天數 − 請假天數）；整段都請假就不算（不會輸）
create or replace function public.week_stats(p_user uuid, p_week date, p_until date default null)
returns table (goal_rate numeric, goal_count int, share_days int, share_rate numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  v_end date := least(p_week + 6, coalesce(p_until, p_week + 6));
  v_days int := greatest(least(p_week + 6, coalesce(p_until, p_week + 6)) - p_week + 1, 1);
  v_leave int;
begin
  if auth.uid() is not null and p_user <> auth.uid() and p_user is distinct from public.partner_id() then
    raise exception 'not allowed';
  end if;
  select count(*)::int into v_leave from leaves l
    where l.user_id = p_user and l.day between p_week and v_end
      and not exists (select 1 from cards c where c.user_id = p_user and c.day = l.day);
  return query
  with days as (
    select d::date as day from generate_series(p_week::timestamp, v_end::timestamp, interval '1 day') d
    where not exists (select 1 from leaves l where l.user_id = p_user and l.day = d::date)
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
    case when v_days - v_leave <= 0 then null
         else least(round(100.0 * (select n from shares) / (v_days - v_leave), 1), 100) end;
end $$;
