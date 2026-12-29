-- A service insert checks a service restriction on the page owner.
-- L0 and the verified badge stay on service_save.
-- Never edit 20261222180000 or 20261222140000.

create or replace function public.enforce_service_standing()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner uuid;
begin
  select b.owner_id into v_owner
    from public.business_profiles b
   where b.id = new.business_id;
  if v_owner is not null and public.trust_feature_restricted('service', v_owner) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Services are restricted on this account.","hint":"trust_restricted_service"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_service_standing() from public, anon, authenticated;

drop trigger if exists enforce_service_standing on public.services;
create trigger enforce_service_standing
  before insert on public.services
  for each row execute function public.enforce_service_standing();
