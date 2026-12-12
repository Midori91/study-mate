-- 即時更新：夥伴上傳小卡、留言、送心情、送出週結算時，畫面不用重新整理就會出現。
-- 在 SQL Editor 執行一次即可（重跑也不會出錯）。
-- 權限照舊：即時更新同樣遵守 RLS，外人收不到你們的任何變動。
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['cards','comments','reactions','pokes','weekly_reviews','review_replies','bet_results','bet_settings']
  loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
