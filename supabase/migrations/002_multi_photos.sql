-- 只有「已經執行過舊版 001_init.sql」的人才需要跑這份：把一張照片改成最多 6 張。
-- 全新安裝直接跑新版 001_init.sql 就好，不用跑這份（重跑也不會出錯）。
alter table public.cards add column if not exists photo_paths text[] not null default '{}';

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'cards' and column_name = 'photo_path') then
    update public.cards set photo_paths = array[photo_path] where photo_path is not null and photo_paths = '{}';
    alter table public.cards drop column photo_path;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cards_photo_paths_max') then
    alter table public.cards add constraint cards_photo_paths_max check (cardinality(photo_paths) <= 6);
  end if;
end $$;
