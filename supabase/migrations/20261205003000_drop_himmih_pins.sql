-- Remove HIMMIH Pins (geo spatial product): tables, RPCs, report pin target, profile avatar trigger.

-- Profile trigger that auto-created a map avatar row.
drop trigger if exists trg_profiles_pin_map_avatar on public.profiles;

-- Dependent tables first (CASCADE removes triggers that block function drops).
drop table if exists public.geo_pin_comments cascade;
drop table if exists public.geo_pin_reactions cascade;
drop table if exists public.pin_map_avatars cascade;
drop table if exists public.geo_pins cascade;

-- Functions / RPCs (signatures from 20260807 / 20261114).
drop function if exists public.get_nearby_geo_pins(double precision, double precision, double precision);
drop function if exists public.get_pin_map_avatars(double precision, double precision, double precision, double precision);
drop function if exists public.list_geo_pin_comments(uuid, integer);
drop function if exists public.ensure_pin_map_avatar();
drop function if exists public.set_pin_map_avatars_updated_at();
drop function if exists public.set_geo_pins_updated_at();
drop function if exists public.force_geo_pins_created_at();
drop function if exists public.enforce_geo_pins_rate_limit();

-- Reports no longer target a pin.
alter table public.reports drop column if exists pin_id;

-- Snapshot trigger: keep post / message / short; drop the geo_pins branch.
create or replace function public.reports_capture_subject()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
begin
  new.subject_snapshot := left(coalesce(
    (select coalesce(nullif(p.title, ''), p.content) from public.posts p where p.id = new.post_id),
    (select m.text from public.messages m where m.id = new.message_id and m.type = 'text'),
    (select s.caption from public.shorts s where s.id = new.short_id)), 500);
  return new;
end;
$$;
revoke all on function public.reports_capture_subject() from public, anon, authenticated, service_role;
