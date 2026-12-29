-- Events, accommodation, and product listings start at level 2.
-- Missing standing is L0. Never edit 20261222210000.

create or replace function public.enforce_l2_create()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid;
begin
  if tg_table_name = 'events' then
    v_uid := coalesce(auth.uid(), new.organizer_id);
  elsif tg_table_name = 'accommodations' then
    v_uid := coalesce(auth.uid(), new.owner_id);
  elsif tg_table_name = 'market_items' then
    v_uid := coalesce(auth.uid(), new.seller_id, public.market_org_owner(new.organization_id));
  else
    v_uid := auth.uid();
  end if;
  if v_uid is not null and public.trust_level_of(v_uid) < 2 then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"This account cannot create that listing yet.","hint":"trust_l2_create"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_l2_create() from public, anon, authenticated;

drop trigger if exists enforce_l2_event on public.events;
create trigger enforce_l2_event
  before insert on public.events
  for each row execute function public.enforce_l2_create();

drop trigger if exists enforce_l2_accommodation on public.accommodations;
create trigger enforce_l2_accommodation
  before insert on public.accommodations
  for each row execute function public.enforce_l2_create();

drop trigger if exists enforce_l2_market on public.market_items;
create trigger enforce_l2_market
  before insert on public.market_items
  for each row execute function public.enforce_l2_create();
