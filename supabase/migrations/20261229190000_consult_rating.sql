-- A customer rates a finished consultation before booking another.
-- Five recent reviews of one specialist that average below 3 open a review queue row.
-- Never edit 20261024140000.

create or replace function public.enforce_consult_rating_before_booking()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.user_id is null then
    return new;
  end if;
  if exists (
    select 1
      from public.bookings b
     where b.user_id = new.user_id
       and b.status in ('approved', 'completed')
       and b.starts_at <= now()
       and not exists (
         select 1 from public.reviews r
          where r.user_id = b.user_id
            and r.business_id = b.business_id
       )
  ) then
    raise sqlstate 'PGRST' using
      message = '{"code":"403","message":"Rate the last consultation before booking another.","hint":"trust_rating_required"}',
      detail  = '{"status":403,"headers":{}}';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_consult_rating_before_booking() from public, anon, authenticated;

drop trigger if exists enforce_consult_rating_before_booking on public.bookings;
create trigger enforce_consult_rating_before_booking
  before insert on public.bookings
  for each row execute function public.enforce_consult_rating_before_booking();

create or replace function public.queue_low_consult_rating()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
  v_avg numeric;
begin
  select count(*)::integer, avg(q.rating)
    into v_count, v_avg
    from (
      select r.rating
        from public.reviews r
       where r.business_id = new.business_id
       order by r.created_at desc, r.id desc
       limit 5
    ) q;
  if v_count < 5 or v_avg is null or v_avg >= 3 then
    return new;
  end if;
  if not exists (
    select 1
      from public.moderation_queue q
     where q.content_type = 'review'
       and q.content_id = new.business_id
       and q.status in ('pending', 'assigned')
  ) then
    insert into public.moderation_queue (content_type, content_id, reason, status)
    values (
      'review',
      new.business_id,
      'The last five consultation ratings average below 3.',
      'pending'
    );
  end if;
  return new;
end;
$$;

revoke all on function public.queue_low_consult_rating() from public, anon, authenticated;

drop trigger if exists queue_low_consult_rating on public.reviews;
create trigger queue_low_consult_rating
  after insert or update of rating on public.reviews
  for each row execute function public.queue_low_consult_rating();
