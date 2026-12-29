-- Dating likes and participation check a dating restriction. L0 is already refused.
-- Never edit 20261222180000.

create or replace function public.enforce_dating_standing()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid;
begin
  if tg_table_name = 'dating_likes' then
    v_uid := coalesce(auth.uid(), new.liker_id);
  else
    v_uid := coalesce(auth.uid(), new.user_id);
  end if;
  if v_uid is not null and public.trust_feature_restricted('dating', v_uid) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Dating is restricted on this account.","hint":"trust_restricted_dating"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_dating_standing() from public, anon, authenticated;

drop trigger if exists enforce_dating_standing_like on public.dating_likes;
create trigger enforce_dating_standing_like
  before insert on public.dating_likes
  for each row execute function public.enforce_dating_standing();

drop trigger if exists enforce_dating_standing_profile on public.dating_profiles;
create trigger enforce_dating_standing_profile
  before insert or update of participating on public.dating_profiles
  for each row execute function public.enforce_dating_standing();
