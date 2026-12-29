-- A publicity screen is a publish. L0 and a restricted publisher cannot insert one.
-- Never edit 20261229150000 or 20261222260000.

create or replace function public.enforce_l0_publish()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid;
begin
  if tg_table_name = 'posts' then
    v_uid := coalesce(auth.uid(), new.author_id);
  elsif tg_table_name in ('turismo_posts', 'publicity_screens') then
    v_uid := coalesce(auth.uid(), new.user_id);
  elsif tg_table_name = 'shorts' then
    v_uid := coalesce(auth.uid(), new.author_user_id);
  else
    v_uid := auth.uid();
  end if;
  if v_uid is not null and public.trust_level_of(v_uid) <= 0 then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"New accounts cannot publish yet.","hint":"trust_l0_publish"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_l0_publish() from public, anon, authenticated;

drop trigger if exists enforce_l0_publish_publicity on public.publicity_screens;
create trigger enforce_l0_publish_publicity
  before insert on public.publicity_screens
  for each row execute function public.enforce_l0_publish();

drop trigger if exists enforce_publicity_publish_restriction on public.publicity_screens;
create trigger enforce_publicity_publish_restriction
  before insert on public.publicity_screens
  for each row execute function public.enforce_story_publish_restriction();
