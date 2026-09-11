-- Professional Hub: the CRM relationship layer plus the server-authoritative
-- aggregates the Hub's Overview/Clients/Schedule/Finance/Analytics sections read.
--
-- Design rules this migration follows deliberately:
--
-- 1. A client is NOT a new identity. `professional_client_relationships` is a
--    join row between an existing business_profiles row and an existing
--    profiles row -- it carries the professional's private pipeline state and
--    nothing else. Clients are discovered from `bookings`; this table only
--    overrides/advances the stage.
-- 2. Nothing accepts a business id from the browser. Every function resolves
--    the caller's business from auth.uid() via hub_owned_business_id(), so a
--    professional can only ever read or write their own pipeline (no IDOR).
-- 3. Private notes are owner-only in both directions: the client the note is
--    about has no policy granting them SELECT, and no RPC returns notes for
--    anyone but the owning professional.
-- 4. Aggregates are computed in SQL, not shipped as rows for the browser to
--    count. The Overview is one round trip.

-- ---------------------------------------------------------------------------
-- Ownership helper
-- ---------------------------------------------------------------------------

-- Returns the business the caller owns, or null. SECURITY DEFINER so it can
-- read business_profiles regardless of the caller's own SELECT policy, but it
-- only ever looks up rows keyed by auth.uid() -- it cannot be steered.
create or replace function public.hub_owned_business_id()
returns uuid
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select bp.id
    from public.business_profiles bp
   where bp.owner_id = auth.uid()
   order by bp.created_at asc nulls last
   limit 1;
$$;

revoke all on function public.hub_owned_business_id() from public, anon;
grant execute on function public.hub_owned_business_id() to authenticated;

-- Raises unless the caller owns a business. Every Hub RPC starts here.
create or replace function public.hub_require_business()
returns uuid
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_business_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  v_business_id := public.hub_owned_business_id();

  if v_business_id is null then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return v_business_id;
end;
$$;

revoke all on function public.hub_require_business() from public, anon;
grant execute on function public.hub_require_business() to authenticated;

-- ---------------------------------------------------------------------------
-- Pipeline stages
-- ---------------------------------------------------------------------------

-- Stable ASCII identifiers. The UI localises them; business logic never
-- compares against a display label.
create table if not exists public.professional_client_relationships (
  business_id uuid not null references public.business_profiles(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  stage text not null default 'new_lead',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (business_id, client_id)
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'professional_client_relationships_stage_check'
  ) then
    alter table public.professional_client_relationships
      add constraint professional_client_relationships_stage_check
      check (stage in (
        'new_lead', 'contacted', 'scheduled', 'active',
        'waiting_documents', 'in_progress', 'completed', 'archived'
      ));
  end if;
end;
$$;

create index if not exists idx_pcr_business_stage
  on public.professional_client_relationships(business_id, stage);

alter table public.professional_client_relationships enable row level security;

-- Only the owning professional. The client themselves is deliberately NOT
-- granted SELECT: how a professional classifies a relationship is the
-- professional's private working state, not shared content.
drop policy if exists pcr_owner_all on public.professional_client_relationships;
create policy pcr_owner_all on public.professional_client_relationships
  for all to authenticated
  using (
    business_id in (
      select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid())
    )
  )
  with check (
    business_id in (
      select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- Private notes
-- ---------------------------------------------------------------------------

create table if not exists public.professional_client_notes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.business_profiles(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  constraint professional_client_notes_body_len check (char_length(body) between 1 and 4000)
);

create index if not exists idx_pcn_business_client
  on public.professional_client_notes(business_id, client_id, created_at desc);

alter table public.professional_client_notes enable row level security;

-- Owner-only, both directions. There is intentionally no policy that would let
-- the subject of a note read it, and no admin-read policy either -- these are
-- the professional's private working notes about a person, so the smallest
-- possible audience is the correct one.
drop policy if exists pcn_owner_all on public.professional_client_notes;
create policy pcn_owner_all on public.professional_client_notes
  for all to authenticated
  using (
    business_id in (
      select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid())
    )
  )
  with check (
    business_id in (
      select bp.id from public.business_profiles bp where bp.owner_id = (select auth.uid())
    )
    and author_id = (select auth.uid())
  );

-- This project has ALTER DEFAULT PRIVILEGES granting ALL on new public tables
-- to anon AND authenticated, so a bare GRANT here would restrict nothing --
-- the REVOKEs are what actually narrows the surface. Notes are append/delete
-- only on purpose: an edited note loses the audit value of what was written.
revoke all on public.professional_client_relationships from anon;
revoke all on public.professional_client_notes from anon;
revoke truncate, references, trigger on public.professional_client_relationships from authenticated;
revoke update, truncate, references, trigger on public.professional_client_notes from authenticated;
grant select, insert, update, delete on public.professional_client_relationships to authenticated;
grant select, insert, delete on public.professional_client_notes to authenticated;

-- ---------------------------------------------------------------------------
-- Client list
-- ---------------------------------------------------------------------------

-- One query, no N+1: each client row already carries its booking counts, next
-- appointment and last interaction. A client is anyone who has ever booked, or
-- anyone the professional has explicitly staged.
create or replace function public.hub_clients(
  p_stage text default null,
  p_search text default null,
  p_limit int default 50,
  p_offset int default 0
)
returns table (
  client_id uuid,
  full_name text,
  avatar_url text,
  stage text,
  bookings_total bigint,
  bookings_pending bigint,
  next_appointment_at timestamptz,
  last_interaction_at timestamptz,
  note_count bigint
)
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_business_id uuid := public.hub_require_business();
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  return query
  with candidates as (
    select b.user_id as client_id from public.bookings b
      where b.business_id = v_business_id and b.user_id is not null
    union
    select r.client_id from public.professional_client_relationships r
      where r.business_id = v_business_id
  ),
  agg as (
    select
      c.client_id,
      count(b.id) as bookings_total,
      count(b.id) filter (where b.status = 'pending') as bookings_pending,
      -- bookings store a naive date + time; anchor them to UTC so the result
      -- matches the timestamptz this function declares (and so the comparison
      -- against now() is timestamptz-to-timestamptz, not a silent coercion).
      min(
        (((b.booking_date::date) + coalesce(b.booking_time::time, '00:00'::time)) at time zone 'utc')
      ) filter (
        where b.status = 'approved'
          and (((b.booking_date::date) + coalesce(b.booking_time::time, '00:00'::time)) at time zone 'utc') >= now()
      ) as next_appointment_at,
      max(b.created_at) as last_booking_at
    from candidates c
    left join public.bookings b
      on b.business_id = v_business_id and b.user_id = c.client_id
    group by c.client_id
  )
  select
    a.client_id,
    p.full_name,
    p.avatar_url,
    coalesce(r.stage, case when a.bookings_pending > 0 then 'new_lead' else 'active' end) as stage,
    a.bookings_total,
    a.bookings_pending,
    a.next_appointment_at,
    greatest(coalesce(a.last_booking_at, r.updated_at), coalesce(r.updated_at, a.last_booking_at)) as last_interaction_at,
    coalesce(n.note_count, 0) as note_count
  from agg a
  join public.profiles p on p.id = a.client_id
  left join public.professional_client_relationships r
    on r.business_id = v_business_id and r.client_id = a.client_id
  left join lateral (
    select count(*) as note_count
      from public.professional_client_notes cn
     where cn.business_id = v_business_id and cn.client_id = a.client_id
  ) n on true
  where (p_stage is null or coalesce(r.stage, case when a.bookings_pending > 0 then 'new_lead' else 'active' end) = p_stage)
    and (v_search is null or p.full_name ilike '%' || v_search || '%')
  order by last_interaction_at desc nulls last
  limit v_limit offset v_offset;
end;
$$;

revoke all on function public.hub_clients(text, text, int, int) from public, anon;
grant execute on function public.hub_clients(text, text, int, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Client detail (includes private notes -- owner only, by construction)
-- ---------------------------------------------------------------------------

create or replace function public.hub_client_detail(p_client_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_business_id uuid := public.hub_require_business();
  v_result jsonb;
begin
  -- The client must actually be related to this business. Without this a
  -- professional could enumerate arbitrary profiles through the detail view.
  if not exists (
    select 1 from public.bookings b
     where b.business_id = v_business_id and b.user_id = p_client_id
    union all
    select 1 from public.professional_client_relationships r
     where r.business_id = v_business_id and r.client_id = p_client_id
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'client', (
      select jsonb_build_object(
        'id', p.id, 'full_name', p.full_name, 'avatar_url', p.avatar_url,
        'username', p.username
      ) from public.profiles p where p.id = p_client_id
    ),
    'stage', coalesce(
      (select r.stage from public.professional_client_relationships r
        where r.business_id = v_business_id and r.client_id = p_client_id),
      'new_lead'
    ),
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', b.id, 'status', b.status,
        'booking_date', b.booking_date, 'booking_time', b.booking_time,
        'service_title', s.title, 'service_price', s.price, 'service_currency', s.currency,
        'created_at', b.created_at
      ) order by b.booking_date desc nulls last)
      from public.bookings b
      left join public.services s on s.id = b.service_id
      where b.business_id = v_business_id and b.user_id = p_client_id
    ), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', cn.id, 'body', cn.body, 'created_at', cn.created_at
      ) order by cn.created_at desc)
      from public.professional_client_notes cn
      where cn.business_id = v_business_id and cn.client_id = p_client_id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.hub_client_detail(uuid) from public, anon;
grant execute on function public.hub_client_detail(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Pipeline mutations
-- ---------------------------------------------------------------------------

create or replace function public.hub_set_client_stage(p_client_id uuid, p_stage text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_business_id uuid := public.hub_require_business();
begin
  if p_stage not in (
    'new_lead', 'contacted', 'scheduled', 'active',
    'waiting_documents', 'in_progress', 'completed', 'archived'
  ) then
    raise exception 'Estado inválido' using errcode = '22023';
  end if;

  -- The client must already have a relationship with this business. Without
  -- this guard a professional could attach any profile id on the platform to
  -- their own pipeline and then write private notes about that person -- an
  -- enumeration path dressed up as a CRM write. Clients enter the pipeline by
  -- booking; this RPC only advances a relationship that already exists.
  if not exists (
    select 1 from public.bookings b
     where b.business_id = v_business_id and b.user_id = p_client_id
    union all
    select 1 from public.professional_client_relationships r
     where r.business_id = v_business_id and r.client_id = p_client_id
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  insert into public.professional_client_relationships (business_id, client_id, stage)
  values (v_business_id, p_client_id, p_stage)
  on conflict (business_id, client_id)
  do update set stage = excluded.stage, updated_at = now();

  return jsonb_build_object('ok', true, 'stage', p_stage);
end;
$$;

revoke all on function public.hub_set_client_stage(uuid, text) from public, anon;
grant execute on function public.hub_set_client_stage(uuid, text) to authenticated;

create or replace function public.hub_add_client_note(p_client_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_business_id uuid := public.hub_require_business();
  v_body text := btrim(coalesce(p_body, ''));
  v_id uuid;
begin
  if char_length(v_body) = 0 or char_length(v_body) > 4000 then
    raise exception 'Nota inválida' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.bookings b
     where b.business_id = v_business_id and b.user_id = p_client_id
    union all
    select 1 from public.professional_client_relationships r
     where r.business_id = v_business_id and r.client_id = p_client_id
  ) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  insert into public.professional_client_notes (business_id, client_id, author_id, body)
  values (v_business_id, p_client_id, auth.uid(), v_body)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

revoke all on function public.hub_add_client_note(uuid, text) from public, anon;
grant execute on function public.hub_add_client_note(uuid, text) to authenticated;

create or replace function public.hub_delete_client_note(p_note_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_business_id uuid := public.hub_require_business();
begin
  delete from public.professional_client_notes
   where id = p_note_id and business_id = v_business_id;

  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.hub_delete_client_note(uuid) from public, anon;
grant execute on function public.hub_delete_client_note(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Overview summary -- one round trip, all counts done in SQL
-- ---------------------------------------------------------------------------

create or replace function public.hub_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_business_id uuid := public.hub_require_business();
  v_today date := (now() at time zone 'utc')::date;
begin
  return jsonb_build_object(
    'business_id', v_business_id,
    'today_appointments', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id
         and b.status = 'approved'
         and b.booking_date::date = v_today
    ),
    'pending_requests', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending'
    ),
    'upcoming_appointments', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select b.id, b.booking_date, b.booking_time, b.status,
               p.full_name as client_name, p.avatar_url as client_avatar,
               b.user_id as client_id, s.title as service_title
          from public.bookings b
          left join public.profiles p on p.id = b.user_id
          left join public.services s on s.id = b.service_id
         where b.business_id = v_business_id
           and b.status in ('pending', 'approved')
           and b.booking_date::date >= v_today
         order by b.booking_date asc, b.booking_time asc
         limit 5
      ) x
    ), '[]'::jsonb),
    'active_clients', (
      select count(distinct c.client_id) from (
        select b.user_id as client_id from public.bookings b
         where b.business_id = v_business_id and b.user_id is not null
        union
        select r.client_id from public.professional_client_relationships r
         where r.business_id = v_business_id
           and r.stage not in ('archived', 'completed')
      ) c
    ),
    'new_leads', (
      select count(distinct b.user_id) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending'
    ),
    'services_count', (
      select count(*) from public.services s where s.business_id = v_business_id
    ),
    'rating', (
      select round(avg(r.rating)::numeric, 1) from public.reviews r
       where r.business_id = v_business_id and r.rating is not null
    ),
    'reviews_count', (
      select count(*) from public.reviews r where r.business_id = v_business_id
    ),
    'is_verified', (
      select bp.is_verified from public.business_profiles bp where bp.id = v_business_id
    )
  );
end;
$$;

revoke all on function public.hub_overview() from public, anon;
grant execute on function public.hub_overview() to authenticated;

-- ---------------------------------------------------------------------------
-- Finance -- professional activity only, per currency, never merged
-- ---------------------------------------------------------------------------

-- Professional service revenue is derived from approved/completed bookings
-- priced by the service they booked. It is grouped BY CURRENCY and never
-- summed across currencies -- the platform has no FX layer for this, so a
-- single blended number would be fiction.
--
-- This is deliberately NOT joined with the AI-credit (Panfilos) wallet or with
-- financial_transactions: those are separate accounting systems and merging
-- them into one balance would be unsafe. The Hub shows them side by side.
create or replace function public.hub_finance_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_business_id uuid := public.hub_require_business();
  v_month_start date := date_trunc('month', now() at time zone 'utc')::date;
begin
  return jsonb_build_object(
    'currency_totals', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select coalesce(s.currency, 'Euro') as currency,
               sum(s.price) filter (
                 where b.booking_date::date >= v_month_start
               ) as month_total,
               sum(s.price) as all_time_total,
               count(b.id) filter (where b.booking_date::date >= v_month_start) as month_bookings
          from public.bookings b
          join public.services s on s.id = b.service_id
         where b.business_id = v_business_id
           and b.status in ('approved', 'completed')
           and s.price is not null
         group by coalesce(s.currency, 'Euro')
      ) x
    ), '[]'::jsonb),
    -- Bookings whose service was deleted or never carried a price. Surfaced so
    -- the total can be read as "of N bookings, M are priced" rather than
    -- silently under-reporting.
    'unpriced_bookings', (
      select count(*) from public.bookings b
        left join public.services s on s.id = b.service_id
       where b.business_id = v_business_id
         and b.status in ('approved', 'completed')
         and (s.id is null or s.price is null)
    ),
    'pending_requests', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending'
    ),
    'recent', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select b.id, b.booking_date, b.status,
               s.title as service_title, s.price as service_price,
               coalesce(s.currency, 'Euro') as currency,
               p.full_name as client_name
          from public.bookings b
          left join public.services s on s.id = b.service_id
          left join public.profiles p on p.id = b.user_id
         where b.business_id = v_business_id
           and b.status in ('approved', 'completed')
         order by b.booking_date desc nulls last
         limit 10
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.hub_finance_summary() from public, anon;
grant execute on function public.hub_finance_summary() to authenticated;

-- ---------------------------------------------------------------------------
-- Analytics -- only what is actually measurable today
-- ---------------------------------------------------------------------------

-- Every number here comes from a real table. Metrics the platform cannot
-- measure yet (page views, search impressions) are absent rather than zeroed,
-- so the UI can label them "not yet measured" instead of showing a false 0.
create or replace function public.hub_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_business_id uuid := public.hub_require_business();
begin
  return jsonb_build_object(
    'followers', (
      select count(*) from public.business_followers f where f.business_id = v_business_id
    ),
    'posts', (
      select count(*) from public.posts po where po.business_id = v_business_id
    ),
    'services', (
      select count(*) from public.services s where s.business_id = v_business_id
    ),
    'bookings_total', (
      select count(*) from public.bookings b where b.business_id = v_business_id
    ),
    'bookings_approved', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status in ('approved', 'completed')
    ),
    'bookings_pending', (
      select count(*) from public.bookings b
       where b.business_id = v_business_id and b.status = 'pending'
    ),
    'distinct_clients', (
      select count(distinct b.user_id) from public.bookings b
       where b.business_id = v_business_id and b.user_id is not null
    ),
    'reviews_count', (
      select count(*) from public.reviews r where r.business_id = v_business_id
    ),
    'rating', (
      select round(avg(r.rating)::numeric, 1) from public.reviews r
       where r.business_id = v_business_id and r.rating is not null
    ),
    'bookings_by_month', coalesce((
      select jsonb_agg(row_to_json(x)) from (
        select to_char(date_trunc('month', b.booking_date::date), 'YYYY-MM') as month,
               count(*) as total,
               count(*) filter (where b.status in ('approved', 'completed')) as approved
          from public.bookings b
         where b.business_id = v_business_id
           and b.booking_date is not null
           and b.booking_date::date >= (now() at time zone 'utc')::date - interval '6 months'
         group by 1 order by 1
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.hub_analytics() from public, anon;
grant execute on function public.hub_analytics() to authenticated;
