-- ============================================================================
-- Verified specialist reviews (the owner, 2026-10-24): "só é possível avaliar se o usuário já teve
-- pelo menos 1 serviço do especialista reservado (RESERVA CONFIRMADA), isso evita fraudes de
-- avaliações … qualquer usuário pode ver as avaliações feitas … proteja este sistema de avaliação
-- para não ser corrompido pelos hackers com ataques".
--
-- Before this, any signed-in account could insert as many reviews of any specialist as it liked
-- straight into public.reviews (the only check was user_id = auth.uid()), review its own page,
-- backdate a review (created_at was writable) and move it to another specialist (business_id was
-- writable by its author).
--
-- From here:
--  * A review exists only for a CONFIRMED session that has come: a booking of the author's, with
--    this specialist, 'approved' (the screens say "Confirmada") or 'completed', whose starts_at has
--    passed. Neither side can cancel a booking once it has started (booking_cancel), so that proof
--    never goes away. The table enforces it itself, whoever writes (reviews_integrity_guard, plus
--    booking_id NOT NULL and its foreign key) — the RPCs below are the polite front of that rule,
--    not the rule.
--  * One review per customer per specialist, which its author may edit or remove. The author, the
--    specialist, the session and the date never change, and the date is the server's clock.
--  * The browser writes only through review_submit / review_delete (SECURITY DEFINER, limited per
--    account, refusals returned as payloads so the limiter counts refused calls too) and reads
--    through specialist_reviews (SECURITY INVOKER: the summary, one bounded page and the caller's
--    own state, in one call). Every member keeps reading every review (SELECT stays); INSERT and
--    UPDATE are revoked; DELETE stays for administrators only (reviews_admin_all, the moderation
--    path), the author's own delete going through review_delete.
--  * A block neither hides a review nor stops a verified customer from writing one: reviews follow
--    the rule 20260911090000 kept for comments ("block removes discovery, not history"), or a
--    specialist could silence a customer by blocking them before the review.
--  * The three reviews written before this rule all predate any confirmed session of their
--    authors. A review whose author has had a confirmed session with that specialist by now is
--    kept and linked to it; the others move to reviews_unverified_20261024 (no grants, RLS on) —
--    docs/runbooks/verified-reviews-rollback.sql puts them back.
--
-- Replaces no existing function (every function here is new), so there is no drift guard. Proven in
-- the disposable-database suite (supabase/tests/specialist_reviews.sql, on committed legacy rows,
-- applied twice; 23 sabotaged copies all caught) and on production inside rolled-back transactions
-- (supabase/tests/specialist_reviews_authorization.mjs --with-migration).
-- No begin/commit of its own (rehearsals run it inside one).
-- ============================================================================

-- The foreign key below takes a lock on bookings: never queue behind a long transaction.
set local lock_timeout = '5s';

-- 1. The legacy rows that no confirmed session backs leave the public table, kept for the rollback.
create table if not exists public.reviews_unverified_20261024 (like public.reviews including all);
alter table public.reviews_unverified_20261024 enable row level security;
revoke all on public.reviews_unverified_20261024 from public, anon, authenticated;
comment on table public.reviews_unverified_20261024 is
  'Reviews written before 20261024140000 that no confirmed session backs; read only by the rollback runbook.';

alter table public.reviews add column if not exists booking_id uuid;
alter table public.reviews add column if not exists session_month date;
alter table public.reviews add column if not exists edited_at timestamptz;

-- The author's latest confirmed session with that specialist, as the trigger below would pick it.
update public.reviews r
   set booking_id = q.id,
       session_month = q.session_month
  from (
    select distinct on (b.user_id, b.business_id)
           b.id, b.user_id, b.business_id,
           (date_trunc('month', b.starts_at at time zone b.time_zone))::date as session_month
      from public.bookings b
     where b.status in ('approved', 'completed')
       and b.starts_at <= now()
     order by b.user_id, b.business_id, b.starts_at desc
  ) q
 where r.booking_id is null
   and q.user_id = r.user_id
   and q.business_id = r.business_id;

insert into public.reviews_unverified_20261024 (id, business_id, user_id, rating, comment, created_at)
select r.id, r.business_id, r.user_id, r.rating, r.comment, r.created_at
  from public.reviews r
 where r.booking_id is null
on conflict (id) do nothing;
delete from public.reviews where booking_id is null;

-- 2. The shape every review now has.
alter table public.reviews
  alter column business_id set not null,
  alter column user_id set not null,
  alter column booking_id set not null,
  alter column session_month set not null,
  alter column rating set not null,
  alter column comment set not null,
  alter column created_at set not null;
alter table public.reviews validate constraint reviews_rating_security_check;

do $do$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.reviews'::regclass and conname = 'reviews_booking_id_fkey') then
    -- A booking only disappears with its customer or its specialist, who take their reviews along.
    alter table public.reviews
      add constraint reviews_booking_id_fkey foreign key (booking_id) references public.bookings(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.reviews'::regclass and conname = 'reviews_one_per_customer') then
    alter table public.reviews add constraint reviews_one_per_customer unique (business_id, user_id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.reviews'::regclass and conname = 'reviews_comment_length') then
    alter table public.reviews
      add constraint reviews_comment_length check (char_length(btrim(comment)) between 10 and 1000);
  end if;
end
$do$;

-- The tab's page order; it also serves every per-specialist count the old index served.
create index if not exists reviews_business_created_idx on public.reviews (business_id, created_at desc, id desc);
drop index if exists public.idx_reviews_business_id;
-- The foreign key's own index (a cascade from bookings finds its review without a scan).
create index if not exists reviews_booking_idx on public.reviews (booking_id);

-- 3. The rule, on the table itself.
create or replace function public.reviews_integrity_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_starts_at timestamptz;
  v_time_zone text;
begin
  if tg_op = 'UPDATE' then
    if new.business_id is distinct from old.business_id
       or new.user_id is distinct from old.user_id
       or new.booking_id is distinct from old.booking_id
       or new.session_month is distinct from old.session_month
       or new.created_at is distinct from old.created_at then
      raise exception 'reviews: the author, the specialist, the session and the date of a review never change'
        using errcode = '42501';
    end if;
    new.edited_at := case
      when (new.rating, new.comment) is distinct from (old.rating, old.comment) then now()
      else old.edited_at
    end;
    return new;
  end if;

  -- INSERT: the confirmed session that entitles this author to review this specialist.
  select b.starts_at, b.time_zone
    into v_starts_at, v_time_zone
    from public.bookings b
   where b.id = new.booking_id
     and b.user_id = new.user_id
     and b.business_id = new.business_id
     and b.status in ('approved', 'completed')
     and b.starts_at <= now();
  if v_starts_at is null then
    raise exception 'reviews: only a customer whose confirmed session has come can review this specialist'
      using errcode = '42501';
  end if;
  if exists (
    select 1 from public.business_profiles bp where bp.id = new.business_id and bp.owner_id = new.user_id
  ) then
    raise exception 'reviews: a specialist cannot review their own page' using errcode = '42501';
  end if;

  new.session_month := (date_trunc('month', v_starts_at at time zone v_time_zone))::date;
  new.created_at := now();
  new.edited_at := null;
  return new;
end;
$function$;
revoke all on function public.reviews_integrity_guard() from public, anon, authenticated;

drop trigger if exists reviews_integrity_guard on public.reviews;
create trigger reviews_integrity_guard
  before insert or update on public.reviews
  for each row execute function public.reviews_integrity_guard();

-- 4. Who may do what with the table.
revoke insert, update on public.reviews from public, anon, authenticated;
drop policy if exists reviews_insert_own on public.reviews;
drop policy if exists reviews_update_own on public.reviews;
drop policy if exists reviews_delete_own on public.reviews;
drop policy if exists compliance_gate_insert_reviews on public.reviews;
drop policy if exists compliance_gate_update_reviews on public.reviews;

-- 5. One review as every screen draws it: the author's public name and photo, never the booking.
-- (By id, not by row: a function of the table's row type would also become a computed column of
-- /rest/v1/reviews.)
create or replace function public.review_json(p_review_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  select jsonb_build_object(
    'id', r.id,
    'rating', r.rating,
    'comment', r.comment,
    'created_at', r.created_at,
    'edited_at', r.edited_at,
    'session_month', to_char(r.session_month, 'YYYY-MM'),
    'author', jsonb_build_object('id', p.id, 'name', p.full_name, 'avatar_url', p.avatar_url)
  )
    from public.reviews r
    join public.profiles p on p.id = r.user_id
   where r.id = p_review_id;
$function$;

-- 6. Writing: one call that creates or edits the caller's review of a specialist.
create or replace function public.review_submit(p_business_id uuid, p_rating integer, p_comment text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_comment text := btrim(coalesce(p_comment, ''));
  v_owner uuid;
  v_listed boolean;
  v_owner_banned boolean;
  v_booking uuid;
  v_next timestamptz;
  v_review_id uuid;
begin
  if v_uid is null then
    raise exception 'reviews: authentication required' using errcode = '42501';
  end if;

  -- The request's own shape first: refused without reading or writing a table.
  if p_business_id is null or p_rating is null or p_rating not between 1 and 5 then
    return jsonb_build_object('ok', false, 'reason', 'review_invalid');
  end if;
  if char_length(v_comment) not between 10 and 1000 then
    return jsonb_build_object('ok', false, 'reason', 'review_comment_length');
  end if;
  if public.text_is_clean(v_comment) is distinct from true then
    return jsonb_build_object('ok', false, 'reason', 'review_comment_invalid');
  end if;
  -- A review is about the session, never a way to send people elsewhere.
  if v_comment ~* '(https?://|www\.)' then
    return jsonb_build_object('ok', false, 'reason', 'review_links_not_allowed');
  end if;

  -- Every call from here on counts, refused or not (the refusals below are payloads, so the
  -- limiter's rows are committed with them).
  if not public.rec_rate_limit('review_submit', 10, 3600)
     or not public.rec_rate_limit('review_submit_daily', 30, 86400) then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;

  if (select public.has_pending_compliance()) then
    return jsonb_build_object('ok', false, 'reason', 'compliance_pending');
  end if;
  if exists (
    select 1 from public.profiles p
     where p.id = v_uid
       and (coalesce(p.is_banned, false) or (p.deactivated_until is not null and p.deactivated_until > now()))
  ) then
    return jsonb_build_object('ok', false, 'reason', 'account_restricted');
  end if;

  select bp.owner_id, public.business_is_listed(bp.status, bp.deactivated_until), coalesce(o.is_banned, false)
    into v_owner, v_listed, v_owner_banned
    from public.business_profiles bp
    left join public.profiles o on o.id = bp.owner_id
   where bp.id = p_business_id;
  if v_owner is null or not v_listed or v_owner_banned then
    return jsonb_build_object('ok', false, 'reason', 'specialist_unavailable');
  end if;
  if v_owner = v_uid then
    return jsonb_build_object('ok', false, 'reason', 'own_profile');
  end if;

  select b.id
    into v_booking
    from public.bookings b
   where b.user_id = v_uid
     and b.business_id = p_business_id
     and b.status in ('approved', 'completed')
     and b.starts_at <= now()
   order by b.starts_at desc
   limit 1;
  if v_booking is null then
    select min(b.starts_at)
      into v_next
      from public.bookings b
     where b.user_id = v_uid
       and b.business_id = p_business_id
       and b.status = 'approved'
       and b.starts_at > now();
    if v_next is not null then
      return jsonb_build_object('ok', false, 'reason', 'session_pending', 'available_at', v_next);
    end if;
    return jsonb_build_object('ok', false, 'reason', 'booking_required');
  end if;

  -- One row per customer and specialist: a second submission edits the first (its session, author
  -- and date stay; the trigger stamps edited_at). Two concurrent calls settle on the unique key.
  insert into public.reviews as r (business_id, user_id, booking_id, rating, comment)
  values (p_business_id, v_uid, v_booking, p_rating, v_comment)
  on conflict (business_id, user_id) do update
    set rating = excluded.rating,
        comment = excluded.comment
  returning r.id into v_review_id;

  return jsonb_build_object('ok', true, 'review', public.review_json(v_review_id));
end;
$function$;

-- 7. Removing: the author's own review of a specialist, and nobody else's.
create or replace function public.review_delete(p_business_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_deleted integer;
begin
  if v_uid is null then
    raise exception 'reviews: authentication required' using errcode = '42501';
  end if;
  if not public.rec_rate_limit('review_delete', 20, 3600) then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;
  delete from public.reviews r where r.business_id = p_business_id and r.user_id = v_uid;
  get diagnostics v_deleted = row_count;
  return jsonb_build_object('ok', true, 'deleted', v_deleted > 0);
end;
$function$;

-- 8. Reading: the "Avaliações" tab in one call — the summary and the caller's own state with the
-- first page, then pages of at most 20 by a (created_at, id) cursor. Under the caller's own rights:
-- reviews and profiles are readable by every member, bookings only the caller's own.
create or replace function public.specialist_reviews(
  p_business_id uuid,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 10
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_limit integer := greatest(1, least(coalesce(p_limit, 10), 20));
  v_owner uuid;
  v_listed boolean;
  v_ids uuid[];
  v_items jsonb;
  v_next jsonb;
  v_summary jsonb;
  v_viewer jsonb;
  v_mine_id uuid;
  v_session_at timestamptz;
  v_service text;
  v_available_at timestamptz;
begin
  if v_uid is null then
    raise exception 'reviews: authentication required' using errcode = '42501';
  end if;
  if (p_before_created_at is null) <> (p_before_id is null) then
    raise exception 'reviews: a page cursor has both its date and its id' using errcode = '22023';
  end if;

  select bp.owner_id, public.business_is_listed(bp.status, bp.deactivated_until)
    into v_owner, v_listed
    from public.business_profiles bp
   where bp.id = p_business_id;
  if v_owner is null or (not v_listed and v_owner <> v_uid) then
    return null;
  end if;

  select array_agg(page.id order by page.created_at desc, page.id desc)
    into v_ids
    from (
      select r.id, r.created_at
        from public.reviews r
       where r.business_id = p_business_id
         and (p_before_created_at is null or (r.created_at, r.id) < (p_before_created_at, p_before_id))
       order by r.created_at desc, r.id desc
       limit v_limit + 1
    ) page;
  if coalesce(array_length(v_ids, 1), 0) > v_limit then
    v_ids := v_ids[1:v_limit];
    select jsonb_build_object('created_at', r.created_at, 'id', r.id)
      into v_next
      from public.reviews r
     where r.id = v_ids[v_limit];
  end if;
  select coalesce(jsonb_agg(public.review_json(page.id) order by page.n), '[]'::jsonb)
    into v_items
    from unnest(coalesce(v_ids, '{}'::uuid[])) with ordinality as page(id, n);

  -- The summary and the caller's state ride on the first page only.
  if p_before_created_at is null then
    select jsonb_build_object(
             'count', count(*),
             'average', round(avg(r.rating)::numeric, 1),
             'distribution', jsonb_build_array(
               count(*) filter (where r.rating = 1),
               count(*) filter (where r.rating = 2),
               count(*) filter (where r.rating = 3),
               count(*) filter (where r.rating = 4),
               count(*) filter (where r.rating = 5)))
      into v_summary
      from public.reviews r
     where r.business_id = p_business_id;

    if v_owner = v_uid then
      v_viewer := jsonb_build_object('state', 'own_profile');
    else
      select r.id into v_mine_id
        from public.reviews r
       where r.business_id = p_business_id and r.user_id = v_uid;
      select b.starts_at, s.title
        into v_session_at, v_service
        from public.bookings b
        left join public.services s on s.id = b.service_id
       where b.user_id = v_uid
         and b.business_id = p_business_id
         and b.status in ('approved', 'completed')
         and b.starts_at <= now()
       order by b.starts_at desc
       limit 1;
      if v_session_at is null then
        select min(b.starts_at)
          into v_available_at
          from public.bookings b
         where b.user_id = v_uid
           and b.business_id = p_business_id
           and b.status = 'approved'
           and b.starts_at > now();
      end if;
      v_viewer := jsonb_build_object(
        'state', case
          when v_mine_id is not null then 'reviewed'
          when v_session_at is not null then 'eligible'
          when v_available_at is not null then 'session_pending'
          else 'booking_required'
        end,
        'session_at', v_session_at,
        'service_title', v_service,
        'available_at', v_available_at,
        'review', public.review_json(v_mine_id)
      );
    end if;
  end if;

  return jsonb_build_object('summary', v_summary, 'viewer', v_viewer, 'items', v_items, 'next', v_next);
end;
$function$;

-- 9. Grants. Postgres grants EXECUTE on a new function to PUBLIC, and anon reaches it through
-- that: both are named explicitly. Members only, like the tab.
revoke all on function public.review_json(uuid) from public, anon;
revoke all on function public.review_submit(uuid, integer, text) from public, anon;
revoke all on function public.review_delete(uuid) from public, anon;
revoke all on function public.specialist_reviews(uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.review_json(uuid) to authenticated, service_role;
grant execute on function public.review_submit(uuid, integer, text) to authenticated, service_role;
grant execute on function public.review_delete(uuid) to authenticated, service_role;
grant execute on function public.specialist_reviews(uuid, timestamptz, uuid, integer) to authenticated, service_role;

comment on function public.review_submit(uuid, integer, text) is
  'Creates or edits the caller''s review of a specialist. Only for a confirmed session that has come (reviews_integrity_guard holds the same rule). Refusals are {ok:false, reason}: review_invalid, review_comment_length, review_comment_invalid, review_links_not_allowed, rate_limited, compliance_pending, account_restricted, specialist_unavailable, own_profile, session_pending (+available_at), booking_required. See src/lib/specialistReviews.ts.';
comment on function public.review_delete(uuid) is
  'Removes the caller''s own review of a specialist: {ok:true, deleted} or {ok:false, reason:rate_limited}.';
comment on function public.specialist_reviews(uuid, timestamptz, uuid, integer) is
  'The Avaliações tab: {summary:{count,average,distribution[1..5]}, viewer:{state,…}, items:[review_json], next:{created_at,id}|null}; summary and viewer only on the first page; null for a page the caller may not see. See src/lib/specialistReviews.ts.';
comment on function public.review_json(uuid) is
  'One review as the screens draw it: rating, comment, dates, session month and the author''s public name and photo — never the booking.';

notify pgrst, 'reload schema';
