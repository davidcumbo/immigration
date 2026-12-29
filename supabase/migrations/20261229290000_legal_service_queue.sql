-- A legal bookable service stays unpublished and opens a review row.
-- Never edit 20261229270000.

create or replace function public.queue_legal_service_review()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_legal boolean;
begin
  if to_regclass('public.moderation_queue') is null then
    return new;
  end if;
  if new.status is distinct from 'pending' then
    return new;
  end if;
  select exists (
    select 1
      from public.business_profiles b
     where b.id = new.business_id
       and (
         lower(coalesce(b.category, '')) = 'legal'
         or 'legal' = any (coalesce(b.categories, '{}'::text[]))
       )
  ) into v_legal;
  if not v_legal then
    return new;
  end if;
  if not exists (
    select 1 from public.moderation_queue q
     where q.content_type = 'service'
       and q.content_id = new.id
       and q.status in ('pending', 'assigned')
  ) then
    insert into public.moderation_queue (content_type, content_id, reason, status)
    values ('service', new.id, 'legal_service', 'pending');
  end if;
  return new;
end;
$$;

revoke all on function public.queue_legal_service_review() from public, anon, authenticated;

drop trigger if exists queue_legal_service_review on public.services;
create trigger queue_legal_service_review
  after insert or update of status, title, description, price on public.services
  for each row execute function public.queue_legal_service_review();
