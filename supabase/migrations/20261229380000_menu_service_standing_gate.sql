-- A menu service insert checks a service restriction on the page owner.
-- Never edit 20261222210000.

create or replace function public.enforce_menu_service_standing()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_business uuid;
  v_owner uuid;
begin
  select m.business_id into v_business
    from public.interactive_menus m
   where m.id = new.menu_id;
  select b.owner_id into v_owner
    from public.business_profiles b
   where b.id = v_business;
  if v_owner is not null and public.trust_feature_restricted('service', v_owner) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Services are restricted on this account.","hint":"trust_restricted_service"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_menu_service_standing() from public, anon, authenticated;

drop trigger if exists enforce_menu_service_standing on public.menu_services;
create trigger enforce_menu_service_standing
  before insert on public.menu_services
  for each row execute function public.enforce_menu_service_standing();
