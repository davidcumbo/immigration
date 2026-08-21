-- Community Management — core schema, scope resolution and RLS.
--
-- This module does NOT introduce a second users/events/attendance system. It
-- layers governance on top of what already exists:
--
--   Global Admin   -> public.user_roles.role = 'admin'      (public.is_admin())
--   Country Leader -> profiles.platform_role = 'leader'     + leadership_country_id
--   City Leader    -> profiles.platform_role = 'coordinator'+ leadership_country_id/_city
--   Organizer      -> events.organizer_id, plus co-organizers recorded here
--   Member         -> everyone else
--
-- `profiles` stays the single source of truth for leader/coordinator so the
-- existing events RLS, checkin_participant() and the admin Leadership tab keep
-- working untouched. community_role_assignments is the normalized ledger: it is
-- authoritative for the new event-scoped Organizer role and carries the
-- soft-revocation history for every role (kept in sync for leader/coordinator by
-- a trigger in the companion migration, so the two can never drift).
--
-- Cities are free text on this platform (there is no cities table) — every scope
-- comparison therefore runs through community_city_key() so "Luanda", "luanda "
-- and "LUANDA" are one scope and cannot be used to slip past a city check.

-- ---------------------------------------------------------------------------
-- 1. City normalization
-- ---------------------------------------------------------------------------

-- IMMUTABLE so it can back generated columns and expression indexes. Accent
-- folding is done with translate() because the unaccent extension is not
-- installed on this instance (verified 2026-08-21).
create or replace function public.community_city_key(p_city text)
returns text
language sql
immutable
parallel safe
set search_path = pg_catalog
as $$
  select nullif(
    btrim(regexp_replace(
      lower(translate(
        coalesce(p_city, ''),
        'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñÝý',
        'aaaaaaaaaaaaeeeeeeeeiiiiiiiioooooooooouuuuuuuuccnnyy'
      )),
      '\s+', ' ', 'g'
    )),
    ''
  );
$$;

grant execute on function public.community_city_key(text) to authenticated, anon;

-- Guard used by the append-only tables below.
create or replace function public.community_block_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Append-only table: % is not allowed on %', tg_op, tg_table_name
    using errcode = '42501';
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Append-only audit log
-- ---------------------------------------------------------------------------

-- Deliberately carries no foreign keys: audit history must outlive the users and
-- events it describes (community data belongs to IMMIH, not to a leader) and must
-- never be rewritten by a cascading ON DELETE SET NULL — which the append-only
-- trigger would reject anyway, blocking the unrelated delete.
create table if not exists public.community_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_role text not null,
  action text not null,
  target_user_id uuid,
  target_resource text,
  target_id uuid,
  country_id uuid,
  city text,
  city_key text generated always as (public.community_city_key(city)) stored,
  event_id uuid,
  previous_state jsonb,
  new_state jsonb,
  outcome text not null default 'success' check (outcome in ('success', 'denied')),
  created_at timestamptz not null default now()
);

create index if not exists idx_community_audit_country_created
  on public.community_audit_log (country_id, created_at desc);
create index if not exists idx_community_audit_city_created
  on public.community_audit_log (country_id, city_key, created_at desc);
create index if not exists idx_community_audit_actor_action_created
  on public.community_audit_log (actor_id, action, created_at desc);
create index if not exists idx_community_audit_target_user
  on public.community_audit_log (target_user_id, created_at desc);

drop trigger if exists trg_community_audit_append_only on public.community_audit_log;
create trigger trg_community_audit_append_only
  before update or delete on public.community_audit_log
  for each row execute function public.community_block_mutation();

-- ---------------------------------------------------------------------------
-- 3. Role assignments (normalized, soft-revocable, scope-constrained)
-- ---------------------------------------------------------------------------

create table if not exists public.community_role_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('country_leader', 'city_leader', 'organizer')),
  country_id uuid references public.countries(id) on delete restrict,
  city text,
  city_key text generated always as (public.community_city_key(city)) stored,
  event_id uuid references public.events(id) on delete cascade,
  status text not null default 'active'
    check (status in ('active', 'revoked', 'suspended', 'expired')),
  assigned_by uuid references public.profiles(id) on delete set null,
  assigned_at timestamptz not null default now(),
  revoked_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  expires_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  -- 'global_admin' is intentionally absent from this CHECK: platform admin is
  -- granted through public.user_roles and can never be minted from here.
  constraint community_role_scope_valid check (
    (role = 'country_leader' and country_id is not null and city is null and event_id is null)
    or (role = 'city_leader' and country_id is not null and city is not null and event_id is null)
    or (role = 'organizer' and event_id is not null and city is null)
  ),
  constraint community_role_revocation_consistent check (
    (status = 'active' and revoked_at is null and revoked_by is null)
    or (status <> 'active')
  )
);

create unique index if not exists uq_community_role_active_organizer
  on public.community_role_assignments (user_id, event_id)
  where status = 'active' and role = 'organizer';

create unique index if not exists uq_community_role_active_city_leader
  on public.community_role_assignments (user_id, country_id, city_key)
  where status = 'active' and role = 'city_leader';

create unique index if not exists uq_community_role_active_country_leader
  on public.community_role_assignments (user_id, country_id)
  where status = 'active' and role = 'country_leader';

-- Indexes chosen for the actual authorization/listing patterns, no speculative extras.
create index if not exists idx_community_roles_user_role_status
  on public.community_role_assignments (user_id, role, status);
create index if not exists idx_community_roles_country_role_status
  on public.community_role_assignments (country_id, role, status);
create index if not exists idx_community_roles_country_city_status
  on public.community_role_assignments (country_id, city_key, role, status);
create index if not exists idx_community_roles_event_status
  on public.community_role_assignments (event_id, status) where role = 'organizer';
create index if not exists idx_community_roles_country_assigned_at
  on public.community_role_assignments (country_id, assigned_at desc);
create index if not exists idx_community_roles_assigned_by
  on public.community_role_assignments (assigned_by);
create index if not exists idx_community_roles_revoked_by
  on public.community_role_assignments (revoked_by);

-- ---------------------------------------------------------------------------
-- 4. Community-level member status (distinct from the global account status)
-- ---------------------------------------------------------------------------

-- Suspending someone from local community activity is NOT a platform ban. The
-- global account lifecycle stays with profiles.status / worker_manage_user().
create table if not exists public.community_member_status (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'suspended')),
  reason text,
  country_id uuid references public.countries(id) on delete set null,
  city text,
  city_key text generated always as (public.community_city_key(city)) stored,
  set_by uuid references public.profiles(id) on delete set null,
  set_at timestamptz not null default now(),
  expires_at timestamptz
);

create index if not exists idx_community_member_status_country
  on public.community_member_status (country_id, status);
create index if not exists idx_community_member_status_set_by
  on public.community_member_status (set_by);

-- ---------------------------------------------------------------------------
-- 5. Incidents
-- ---------------------------------------------------------------------------

create table if not exists public.community_incidents (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in (
    'conduct', 'safety', 'harassment', 'no_show', 'payment', 'venue', 'other'
  )),
  severity text not null default 'medium' check (severity in ('low', 'medium', 'high')),
  title text not null check (btrim(title) <> ''),
  description text not null check (btrim(description) <> ''),
  reported_by uuid references public.profiles(id) on delete set null,
  subject_user_id uuid references public.profiles(id) on delete set null,
  country_id uuid not null references public.countries(id) on delete restrict,
  city text,
  city_key text generated always as (public.community_city_key(city)) stored,
  event_id uuid references public.events(id) on delete set null,
  evidence jsonb not null default '[]'::jsonb,
  status text not null default 'open'
    check (status in ('open', 'under_review', 'resolved', 'escalated', 'dismissed')),
  resolution text,
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_community_incidents_country_created
  on public.community_incidents (country_id, created_at desc);
create index if not exists idx_community_incidents_country_city_created
  on public.community_incidents (country_id, city_key, created_at desc);
create index if not exists idx_community_incidents_status
  on public.community_incidents (country_id, status);
create index if not exists idx_community_incidents_subject
  on public.community_incidents (subject_user_id);
create index if not exists idx_community_incidents_event
  on public.community_incidents (event_id);
create index if not exists idx_community_incidents_reported_by
  on public.community_incidents (reported_by);
create index if not exists idx_community_incidents_resolved_by
  on public.community_incidents (resolved_by);

-- Append-only timeline: a local leader can move an incident's status but can
-- never erase how it got there.
create table if not exists public.community_incident_updates (
  id bigint generated always as identity primary key,
  incident_id uuid not null references public.community_incidents(id) on delete cascade,
  author_id uuid,
  previous_status text,
  new_status text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists idx_community_incident_updates_incident
  on public.community_incident_updates (incident_id, created_at);

drop trigger if exists trg_community_incident_updates_append_only on public.community_incident_updates;
create trigger trg_community_incident_updates_append_only
  before update or delete on public.community_incident_updates
  for each row execute function public.community_block_mutation();

-- ---------------------------------------------------------------------------
-- 6. Operational reports (qualitative; statistics are snapshotted, not typed in)
-- ---------------------------------------------------------------------------

create table if not exists public.community_reports (
  id uuid primary key default gen_random_uuid(),
  report_type text not null check (report_type in (
    'monthly_country', 'city_activity', 'event_followup', 'community_growth'
  )),
  title text not null check (btrim(title) <> ''),
  country_id uuid not null references public.countries(id) on delete restrict,
  city text,
  city_key text generated always as (public.community_city_key(city)) stored,
  event_id uuid references public.events(id) on delete set null,
  period_start date,
  period_end date,
  problems text,
  needs text,
  feedback text,
  challenges text,
  recommendations text,
  priorities text,
  stats jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'submitted')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint community_reports_period_ordered check (
    period_start is null or period_end is null or period_end >= period_start
  )
);

create index if not exists idx_community_reports_country_created
  on public.community_reports (country_id, created_at desc);
create index if not exists idx_community_reports_country_city_created
  on public.community_reports (country_id, city_key, created_at desc);
create index if not exists idx_community_reports_created_by
  on public.community_reports (created_by);
create index if not exists idx_community_reports_event
  on public.community_reports (event_id);

-- ---------------------------------------------------------------------------
-- 7. Scoped bulk communications (delivery reuses public.notifications)
-- ---------------------------------------------------------------------------

create table if not exists public.community_communications (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  scope text not null check (scope in ('country', 'city', 'event')),
  country_id uuid not null references public.countries(id) on delete restrict,
  city text,
  city_key text generated always as (public.community_city_key(city)) stored,
  event_id uuid references public.events(id) on delete set null,
  subject text not null check (btrim(subject) <> ''),
  body text not null check (btrim(body) <> ''),
  recipient_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_community_comms_country_created
  on public.community_communications (country_id, created_at desc);
create index if not exists idx_community_comms_country_city_created
  on public.community_communications (country_id, city_key, created_at desc);
create index if not exists idx_community_comms_actor
  on public.community_communications (actor_id, created_at desc);
create index if not exists idx_community_comms_event
  on public.community_communications (event_id);

-- ---------------------------------------------------------------------------
-- 8. Role + scope resolution (trusted, derived from database state only)
-- ---------------------------------------------------------------------------

-- The caller's community role. Takes no input — it is derived entirely from
-- auth.uid() and server-side state, so a forged payload cannot change it.
create or replace function public.community_role()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select case
    when auth.uid() is null then 'anonymous'
    when public.is_admin() then 'global_admin'
    else coalesce(
      (select case p.platform_role
                when 'leader' then 'country_leader'
                when 'coordinator' then 'city_leader'
                else null
              end
         from public.profiles p
        where p.id = auth.uid()
          and p.leadership_country_id is not null
          and coalesce(p.status, 'active') = 'active'
          and coalesce(p.is_banned, false) = false),
      case when exists (
        select 1 from public.community_role_assignments a
         where a.user_id = auth.uid() and a.role = 'organizer' and a.status = 'active'
      ) or exists (
        select 1 from public.events e where e.organizer_id = auth.uid()
      ) then 'organizer' end,
      'member'
    )
  end;
$$;

-- The country a leader/city leader governs (null for admins and members).
create or replace function public.community_scope_country()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p.leadership_country_id
    from public.profiles p
   where p.id = auth.uid()
     and p.platform_role in ('leader', 'coordinator')
     and coalesce(p.status, 'active') = 'active'
     and coalesce(p.is_banned, false) = false;
$$;

-- The normalized city a City Leader governs (null for every other role).
create or replace function public.community_scope_city_key()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.community_city_key(p.leadership_city)
    from public.profiles p
   where p.id = auth.uid()
     and p.platform_role = 'coordinator'
     and coalesce(p.status, 'active') = 'active'
     and coalesce(p.is_banned, false) = false;
$$;

-- Event-scoped organizer check: the event's own organizer_id (the existing
-- source of truth) OR an active co-organizer assignment.
create or replace function public.community_is_organizer_of(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_event_id is not null and auth.uid() is not null and (
    exists (select 1 from public.events e
             where e.id = p_event_id and e.organizer_id = auth.uid())
    or exists (select 1 from public.community_role_assignments a
                where a.user_id = auth.uid() and a.role = 'organizer'
                  and a.status = 'active' and a.event_id = p_event_id)
  );
$$;

revoke all on function public.community_role() from public, anon;
revoke all on function public.community_scope_country() from public, anon;
revoke all on function public.community_scope_city_key() from public, anon;
revoke all on function public.community_is_organizer_of(uuid) from public, anon;
grant execute on function public.community_role() to authenticated;
grant execute on function public.community_scope_country() to authenticated;
grant execute on function public.community_scope_city_key() to authenticated;
grant execute on function public.community_is_organizer_of(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. The authorization matrix, in one place
-- ---------------------------------------------------------------------------

-- Which permissions each role may EVER hold, before any scope check. Mirrored
-- by src/lib/communityPermissions.ts; that copy exists for UX only and never
-- decides access.
create or replace function public.community_role_grants(p_role text, p_permission text)
returns boolean
language sql
immutable
parallel safe
set search_path = pg_catalog
as $$
  select case p_role
    when 'global_admin' then p_permission in (
      'community.dashboard.read','community.members.read','community.members.manage',
      'community.team.read','community.organizers.assign','community.city_leaders.assign',
      'community.country_leaders.assign','community.events.read','community.attendance.read',
      'community.contributions.read','community.communications.send','community.incidents.read',
      'community.incidents.manage','community.reports.read','community.reports.create',
      'community.audit.read','community.admin.override'
    )
    when 'country_leader' then p_permission in (
      'community.dashboard.read','community.members.read','community.members.manage',
      'community.team.read','community.organizers.assign','community.city_leaders.assign',
      'community.events.read','community.attendance.read','community.contributions.read',
      'community.communications.send','community.incidents.read','community.incidents.manage',
      'community.reports.read','community.reports.create','community.audit.read'
    )
    when 'city_leader' then p_permission in (
      'community.dashboard.read','community.members.read','community.members.manage',
      'community.team.read','community.organizers.assign','community.events.read',
      'community.attendance.read','community.contributions.read','community.communications.send',
      'community.incidents.read','community.incidents.manage','community.reports.read',
      'community.reports.create','community.audit.read'
    )
    when 'organizer' then p_permission in (
      'community.dashboard.read','community.members.read','community.events.read',
      'community.attendance.read','community.contributions.read','community.communications.send'
    )
    else false
  end;
$$;

grant execute on function public.community_role_grants(text, text) to authenticated;

-- The single gate every Community Management read and write goes through.
-- Answers: does the caller hold this permission *for this exact scope*?
--
-- Scope containment rules:
--   global_admin   any scope, including the global (null country) scope
--   country_leader only p_country_id = their own country; any city inside it
--   city_leader    only their own country AND their own city
--   organizer      only through p_event_id, and only for events they organize
create or replace function public.community_can(
  p_permission text,
  p_country_id uuid default null,
  p_city text default null,
  p_event_id uuid default null
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  v_country uuid;
  v_city_key text;
  v_event_country uuid;
  v_event_city_key text;
begin
  if auth.uid() is null then
    return false;
  end if;

  v_role := public.community_role();

  if not public.community_role_grants(v_role, p_permission) then
    return false;
  end if;

  -- Resolve the event's own scope once; every role below is checked against it
  -- so an event id can never be used to reach outside the caller's country/city.
  if p_event_id is not null then
    select e.country_id, public.community_city_key(e.city)
      into v_event_country, v_event_city_key
      from public.events e where e.id = p_event_id;
    if v_event_country is null then
      return false;  -- unknown event: fail closed
    end if;
  end if;

  if v_role = 'global_admin' then
    return true;
  end if;

  if v_role = 'organizer' then
    -- Organizers are strictly event-scoped: no event id, no access.
    return p_event_id is not null and public.community_is_organizer_of(p_event_id);
  end if;

  v_country := public.community_scope_country();
  if v_country is null then
    return false;
  end if;

  -- A country id must be supplied and must be the caller's own. The null country
  -- is the *global* scope and is reserved for the Global Admin.
  if p_country_id is null or p_country_id <> v_country then
    return false;
  end if;

  if p_event_id is not null and v_event_country <> v_country then
    return false;
  end if;

  if v_role = 'country_leader' then
    return true;
  end if;

  if v_role = 'city_leader' then
    v_city_key := public.community_scope_city_key();
    if v_city_key is null then
      return false;
    end if;
    if p_city is not null and public.community_city_key(p_city) is distinct from v_city_key then
      return false;
    end if;
    if p_event_id is not null and v_event_city_key is distinct from v_city_key then
      return false;
    end if;
    return true;
  end if;

  return false;
end;
$$;

revoke all on function public.community_can(text, uuid, text, uuid) from public, anon;
grant execute on function public.community_can(text, uuid, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Row Level Security — deny by default, every policy scope-checked
-- ---------------------------------------------------------------------------

alter table public.community_audit_log          enable row level security;
alter table public.community_role_assignments   enable row level security;
alter table public.community_member_status      enable row level security;
alter table public.community_incidents          enable row level security;
alter table public.community_incident_updates   enable row level security;
alter table public.community_reports            enable row level security;
alter table public.community_communications     enable row level security;

-- No table privileges for anonymous visitors at all, and no write privileges for
-- ordinary sessions: every mutation goes through a vetted SECURITY DEFINER RPC.
-- (An RLS policy alone would not be enough — GRANTs are the outer gate.)
revoke all on public.community_audit_log        from anon, authenticated;
revoke all on public.community_role_assignments from anon, authenticated;
revoke all on public.community_member_status    from anon, authenticated;
revoke all on public.community_incidents        from anon, authenticated;
revoke all on public.community_incident_updates from anon, authenticated;
revoke all on public.community_reports          from anon, authenticated;
revoke all on public.community_communications   from anon, authenticated;

grant select on public.community_audit_log        to authenticated;
grant select on public.community_role_assignments to authenticated;
grant select on public.community_member_status    to authenticated;
grant select on public.community_incidents        to authenticated;
grant select on public.community_incident_updates to authenticated;
grant select on public.community_reports          to authenticated;
grant select on public.community_communications   to authenticated;

-- Audit: readable only inside the caller's scope; never writable from a session.
drop policy if exists community_audit_select on public.community_audit_log;
create policy community_audit_select on public.community_audit_log
  for select to authenticated
  using (public.community_can('community.audit.read', country_id, city, event_id));

-- Role assignments: your own rows, or rows inside a scope you may read.
drop policy if exists community_roles_select on public.community_role_assignments;
create policy community_roles_select on public.community_role_assignments
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.community_can('community.team.read', country_id, city, event_id)
  );

drop policy if exists community_member_status_select on public.community_member_status;
create policy community_member_status_select on public.community_member_status
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.community_can('community.members.read', country_id, city)
  );

drop policy if exists community_incidents_select on public.community_incidents;
create policy community_incidents_select on public.community_incidents
  for select to authenticated
  using (public.community_can('community.incidents.read', country_id, city, event_id));

drop policy if exists community_incident_updates_select on public.community_incident_updates;
create policy community_incident_updates_select on public.community_incident_updates
  for select to authenticated
  using (exists (
    select 1 from public.community_incidents i
     where i.id = incident_id
       and public.community_can('community.incidents.read', i.country_id, i.city, i.event_id)
  ));

drop policy if exists community_reports_select on public.community_reports;
create policy community_reports_select on public.community_reports
  for select to authenticated
  using (public.community_can('community.reports.read', country_id, city, event_id));

drop policy if exists community_comms_select on public.community_communications;
create policy community_comms_select on public.community_communications
  for select to authenticated
  using (public.community_can('community.communications.send', country_id, city, event_id));

-- ---------------------------------------------------------------------------
-- 11. Expression indexes backing the scoped membership queries
-- ---------------------------------------------------------------------------

-- Cities live as free text on events/profiles; these make the normalized
-- comparisons used by every scoped listing index-backed rather than seq scans.
create index if not exists idx_events_country_city_key
  on public.events (country_id, public.community_city_key(city));
create index if not exists idx_profiles_country_key
  on public.profiles (public.community_city_key(country));
create index if not exists idx_profiles_current_city_key
  on public.profiles (public.community_city_key(current_city));
create index if not exists idx_event_participants_user_status
  on public.event_participants (user_id, status);
