-- Run in the Supabase SQL Editor. Lists every FK in `public` and what happens
-- on delete. For account deletion to work, every chain that leads to
-- auth.users must be CASCADE (or SET NULL where rows should survive).
select
  conrelid::regclass  as table_name,
  conname             as constraint_name,
  confrelid::regclass as references_table,
  case confdeltype
    when 'a' then 'NO ACTION  <-- will BLOCK deletion'
    when 'r' then 'RESTRICT   <-- will BLOCK deletion'
    when 'c' then 'CASCADE'
    when 'n' then 'SET NULL'
    when 'd' then 'SET DEFAULT'
  end as on_delete
from pg_constraint
where contype = 'f'
  and connamespace = 'public'::regnamespace
order by 1, 2;

-- Example fix (adjust names to match the output above):
-- alter table public.profiles drop constraint profiles_user_id_fkey,
--   add constraint profiles_user_id_fkey foreign key (user_id)
--   references auth.users(id) on delete cascade;
