-- The "cartaz": the full-height 9:16 image rendered behind a profile.
-- profiles grants SELECT column by column (PII columns are withheld), so a new
-- column is invisible to authenticated until it is granted explicitly.
alter table public.profiles add column if not exists poster_url text;
grant select (poster_url) on public.profiles to authenticated;
