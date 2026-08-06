-- Expand profiles with personalization fields (personal info, origin, current
-- location, languages, profession, interests). All nullable / no defaults besides
-- the two array columns, so existing rows and the "fill in later" flow keep working.
alter table public.profiles
  add column if not exists gender text,
  add column if not exists birth_date date,
  add column if not exists bio text,
  add column if not exists origin_continent text,
  add column if not exists origin_country text,
  add column if not exists origin_city text,
  add column if not exists current_city text,
  add column if not exists spoken_languages text[] not null default '{}'::text[],
  add column if not exists profession text,
  add column if not exists interests text[] not null default '{}'::text[];
