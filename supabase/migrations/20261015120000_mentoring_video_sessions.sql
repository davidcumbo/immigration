-- Mentoring by video: one session per approved booking, between the owner of the business
-- (the mentor) and the customer (the client), held in Cloudflare RealtimeKit and joined from
-- inside the app. No recording, no chat, no payment (owner's decisions).
--
-- WHY A SEPARATE TABLE and not columns on bookings. `bookings` is a row the browser writes and
-- reads under RLS, with SELECT/INSERT/UPDATE/DELETE granted to `authenticated`. What a session
-- carries must never be readable or writable by a client: the provider's meeting and
-- participant ids, the sealed join tokens, and the job state (leases, attempts, back-off, the
-- closing state). Putting that on `bookings` would mean column-level grants on a table whose
-- policies the booking screens rely on, and a deploy-order trap (narrowing grants before the
-- frontend stops selecting them takes production down — see 2026-10-05). A table with RLS on,
-- NO policies and NO client grants is the simplest thing that fails closed. `booking_id` is
-- ON DELETE SET NULL, not CASCADE: a meeting that was opened at the provider must still be
-- closed there after the booking is deleted, so the closing scanner needs the row to survive.
--
-- WHY BYTEA for the tokens. A RealtimeKit participant token is a bearer credential valid for
-- ~100 days. The Worker seals it (AES-GCM, a key the database never has) BEFORE storing it, so
-- the database never holds a plaintext provider token: a dump, a read-only leak or a wrong
-- grant yields ciphertext nobody can join with. The sealed bytes are stored as bytea so the
-- column can never be mistaken for a readable string, takes no part in any text validation,
-- search projection or LIKE, and PostgREST cannot render it as text. Between the Worker and the
-- database the bytes travel as base64 TEXT inside jsonb, because the RPC surface speaks JSON:
-- the service functions take `p_token_sealed text` and store decode(…, 'base64'); the join
-- ticket returns encode(…, 'base64') with the line wraps removed.
--
-- TIME. A booking is a wall-clock date and hour. The business's new `timezone` column (an IANA
-- name, validated against pg_timezone_names by trigger, like events.timezone) is what turns it
-- into an instant: starts_at = (booking_date + booking_time) AT TIME ZONE timezone. The duration
-- is parsed from services.duration, the free text the service editor writes ("45 minutos",
-- "2 hours"); days and anything unreadable mean 60 minutes, and the result is clamped to
-- 15..180. A business with NO timezone has no sessions and no join: the one honest answer when
-- the instant is unknown is "unavailable", never a guess. Every window decision uses the
-- database clock, now(): the browser's clock is an input nobody trusts.
--
--   join_opens_at            = starts_at - 10 min
--   ends_at                  = starts_at + duration
--   token_release_closes_at  = ends_at + 15 min     (the join ticket stops handing out tokens)
--   close_due_at             = ends_at + 30 min     (the closing scanner tells the provider)
--
-- ROLES. mentor = business_profiles.owner_id of bookings.business_id; client = bookings.user_id.
-- A booking where mentor = client is unavailable, as is a pair with a block between them
-- (public.users_are_blocked, the same primitive the booking guard and messaging use) and a pair
-- where either account is banned or deactivated (public.business_account_blocked, the Business
-- product's own test: profiles.is_banned or profiles.status in deactivated/banned).
--
-- ONE LIVE ROW PER BOOKING, not one row. A booking withdrawn and approved again (an early close)
-- keeps its closed row for the record and gets a fresh scheduled one, so the uniqueness is a
-- partial index on the scheduled row and every lookup by booking_id reads that row alone.
--
-- GATES ARE NULL-SAFE. A refusal is written `x IS DISTINCT FROM TRUE` / `IS DISTINCT FROM
-- 'approved'`, never `if not x` or `x <> 'approved'`: a record left empty by a no-row SELECT
-- INTO, a column a later migration makes nullable, a row a direct write left half-filled — all
-- read NULL, and NULL must refuse like false. The suite lifts the bookings NOT NULLs inside its
-- transaction to prove the functions do not lean on them.
--
-- PRIVILEGES. This project grants new functions to anon/authenticated by default (ALTER DEFAULT
-- PRIVILEGES), so every function below carries an explicit REVOKE, and only then a GRANT to
-- exactly one role: `authenticated` for what a signed-in person asks about their own booking,
-- `service_role` for what only the Worker's jobs do. The table itself is reachable by nobody
-- but service_role and the SECURITY DEFINER functions.

-- ---------------------------------------------------------------------------
-- 1. business_profiles.timezone
-- ---------------------------------------------------------------------------
alter table public.business_profiles add column if not exists timezone text;

comment on column public.business_profiles.timezone is
  'IANA time zone of the business''s booking hours (e.g. Europe/Lisbon). NULL means no zone was '
  'recorded: bookings then have no instant, so no mentoring session exists and nobody can join.';

-- Validated by trigger rather than CHECK, exactly like events.timezone: the only authoritative
-- list is pg_timezone_names, which a CHECK cannot read (subquery) and which changes over time.
create or replace function public.validate_business_timezone()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.timezone is not null then
    new.timezone := btrim(new.timezone);
    if new.timezone = '' then
      new.timezone := null;
    elsif not exists (select 1 from pg_timezone_names z where z.name = new.timezone) then
      raise exception 'Fuso horário inválido: %', new.timezone using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.validate_business_timezone() from public, anon, authenticated;

drop trigger if exists trg_business_profiles_validate_timezone on public.business_profiles;
create trigger trg_business_profiles_validate_timezone
  before insert or update of timezone on public.business_profiles
  for each row execute function public.validate_business_timezone();

-- ---------------------------------------------------------------------------
-- 2. The table
-- ---------------------------------------------------------------------------
create table if not exists public.mentoring_sessions (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings(id) on delete set null,
  business_id uuid references public.business_profiles(id) on delete set null,
  mentor_id uuid references public.profiles(id) on delete set null,
  client_id uuid references public.profiles(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  time_zone text not null,
  duration_minutes integer not null,
  status text not null default 'scheduled',
  -- Provisioning: the Worker's job creates the meeting and the two participants at the
  -- provider, under a lease so two Workers never provision the same session twice.
  provision_state text not null default 'pending',
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  last_error text,
  provider_meeting_id text unique,
  mentor_participant_id text,
  mentor_token_sealed bytea,
  client_participant_id text,
  client_token_sealed bytea,
  tokens_issued_at timestamptz,
  mentor_joined_at timestamptz,
  client_joined_at timestamptz,
  -- Closing: once the session is over (or its booking withdrawn) the provider is told, under
  -- the same lease columns.
  close_state text not null default 'none',
  closed_at timestamptz,
  close_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mentoring_sessions_duration_check check (duration_minutes between 15 and 180),
  constraint mentoring_sessions_window_check check (ends_at > starts_at),
  constraint mentoring_sessions_status_check check (status in ('scheduled', 'closed')),
  constraint mentoring_sessions_provision_state_check check (provision_state in ('pending', 'ready', 'failed')),
  constraint mentoring_sessions_close_state_check check (close_state in ('none', 'pending', 'done')),
  constraint mentoring_sessions_attempts_check check (attempts >= 0),
  -- Every text column holds a code, an id or an IANA name: short and plain, never free text.
  constraint mentoring_sessions_short_text_check check (
    char_length(time_zone) <= 64
    and coalesce(char_length(last_error), 0) <= 64
    and coalesce(char_length(provider_meeting_id), 0) <= 128
    and coalesce(char_length(mentor_participant_id), 0) <= 128
    and coalesce(char_length(client_participant_id), 0) <= 128
    and coalesce(char_length(close_reason), 0) <= 32),
  -- A sealed token is a few hundred bytes; a column that could hold megabytes invites misuse.
  constraint mentoring_sessions_token_size_check check (
    coalesce(octet_length(mentor_token_sealed), 0) <= 16384
    and coalesce(octet_length(client_token_sealed), 0) <= 16384)
);

comment on table public.mentoring_sessions is
  'One LIVE video mentoring session per approved booking (closed rows stay for the record). Reachable only '
  'by service_role and the mentoring_* SECURITY DEFINER functions: it holds provider ids, sealed join tokens '
  'and job leases.';

-- One live session per booking. A closed row (the booking withdrawn, then approved again) stays
-- and must not block the fresh one, so the uniqueness is on the scheduled row alone; every lookup
-- by booking_id picks that row, and materializing conflicts on this index. The plain UNIQUE an
-- earlier draft put on the column is dropped where it exists.
alter table public.mentoring_sessions drop constraint if exists mentoring_sessions_booking_id_key;
create unique index if not exists mentoring_sessions_booking_scheduled_uidx
  on public.mentoring_sessions (booking_id) where status = 'scheduled';

create index if not exists mentoring_sessions_mentor_idx on public.mentoring_sessions (mentor_id, starts_at);
create index if not exists mentoring_sessions_client_idx on public.mentoring_sessions (client_id, starts_at);
-- The provisioning scanner: what is due, in order.
create index if not exists mentoring_sessions_provision_due_idx on public.mentoring_sessions (next_attempt_at)
  where status = 'scheduled' and provision_state <> 'ready';
-- The closing scanner: what is waiting for the provider, and what may become due.
create index if not exists mentoring_sessions_close_pending_idx on public.mentoring_sessions (starts_at)
  where close_state = 'pending';
create index if not exists mentoring_sessions_close_due_idx on public.mentoring_sessions (ends_at)
  where close_state = 'none';
-- The materializing scanner reads approved bookings by day.
create index if not exists bookings_approved_date_idx on public.bookings (booking_date)
  where status = 'approved';

-- Fail closed: RLS on with no policy, and no client grant. service_role bypasses RLS; the
-- functions below are SECURITY DEFINER and read it as the owner.
alter table public.mentoring_sessions enable row level security;
revoke all on public.mentoring_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.mentoring_sessions to service_role;

-- ---------------------------------------------------------------------------
-- 3. Helpers (internal: no client role can call them)
-- ---------------------------------------------------------------------------

-- Same PostgREST convention as booking_refuse() and specialist_refuse(): SQLSTATE 'PGRST'
-- becomes a real HTTP status and `hint` is the stable identifier the client translates.
create or replace function public.mentoring_refuse(p_status integer, p_hint text, p_message text)
returns void
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise sqlstate 'PGRST' using
    message = json_build_object('code', p_status::text, 'message', p_message, 'hint', p_hint)::text,
    detail  = json_build_object('status', p_status, 'headers', json_build_object())::text;
end;
$$;

revoke all on function public.mentoring_refuse(integer, text, text) from public, anon, authenticated;

-- services.duration is the free text the service editor writes, in the editor's language.
-- Production holds "45 minutos", "45 mins", "7 days", "7 dias", "5 days", "12 dias", "2 dias" and
-- "3 mois" (read 2026-10-15). The text is read as ONE number and ONE unit, nothing else:
-- minutes (minuto/minutos/minute/minutes/min/mins/m) or hours (h/hr/hrs/hora/horas/hour/hours/
-- heure/heures), case-insensitive, with or without a space, a decimal comma or point allowed
-- ("1,5 horas"). Days, weeks and months (dias/days/semanas/weeks/mois/months…), composites
-- ("1h30", "2 hours 15 minutes") and anything else unreadable mean an hour: a video session is
-- not a seven-day service, and a guess at a composite is still a guess. The answer is clamped
-- to what a session can be: 15 to 180 minutes.
create or replace function public.mentoring_duration_minutes(p_duration text)
returns integer
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  v_match   text[];
  v_minutes numeric;
begin
  -- Anchored at both ends: the whole text is the number and the unit (a trailing period
  -- allowed), so "3 mois" cannot be read as 3 m(inutes) and "1h30" is not 1 h.
  v_match := regexp_match(lower(btrim(coalesce(p_duration, ''))),
    '^(\d+(?:[.,]\d+)?)\s*(minutos|minutes|minuto|minute|mins|min|m|horas|hours|heures|heure|hora|hour|hrs|hr|h)\.?$');
  if v_match is null then
    return 60;
  end if;
  v_minutes := replace(v_match[1], ',', '.')::numeric
               * case when left(v_match[2], 1) = 'h' then 60 else 1 end;
  return least(180, greatest(15, round(v_minutes)))::integer;
end;
$$;

revoke all on function public.mentoring_duration_minutes(text) from public, anon, authenticated;

-- The instant a booking's wall-clock slot starts, read in the business's zone. NULL in, NULL
-- out: a business without a zone has no instant, and every caller treats NULL as "no session".
create or replace function public.mentoring_starts_at(p_date date, p_time time, p_time_zone text)
returns timestamptz
language sql
stable
set search_path = pg_catalog, public
as $$
  select case
    when p_date is null or p_time is null or p_time_zone is null then null
    else (p_date + p_time) at time zone p_time_zone
  end;
$$;

revoke all on function public.mentoring_starts_at(date, time, text) from public, anon, authenticated;

-- Everything a booking decides about its session, computed the one way every path computes it:
-- primary-key reads only (bookings, business_profiles, services, profiles, user_blocks).
-- `eligible` is the fail-closed gate: an owner, a zone (so an instant), two different people,
-- neither banned nor deactivated, with no block between them. It is a plain SQL boolean, so a
-- NULL operand (a customer-less row, should the column ever allow one) reads NULL rather than
-- false: a WHERE clause drops NULL on its own, and plpgsql callers ask `IS DISTINCT FROM TRUE`,
-- never `NOT eligible`, which NULL slips past. The booking's status is returned, not judged —
-- each caller judges it.
create or replace function public.mentoring_booking_facts(p_booking_id uuid)
returns table (
  booking_id uuid, business_id uuid, mentor_id uuid, client_id uuid, booking_status text,
  time_zone text, starts_at timestamptz, ends_at timestamptz, duration_minutes integer, eligible boolean)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select b.id, b.business_id, bp.owner_id, b.user_id, b.status,
         bp.timezone, w.starts_at, w.starts_at + make_interval(mins => w.minutes), w.minutes,
         (bp.owner_id is not null
          and bp.timezone is not null
          and w.starts_at is not null
          and bp.owner_id <> b.user_id
          and exists (select 1 from public.profiles pm where pm.id = bp.owner_id)
          and not public.business_account_blocked(bp.owner_id)
          and not public.business_account_blocked(b.user_id)
          and not public.users_are_blocked(b.user_id, bp.owner_id))
    from public.bookings b
    left join public.business_profiles bp on bp.id = b.business_id
    left join public.services sv on sv.id = b.service_id
    cross join lateral (
      select public.mentoring_starts_at(b.booking_date, b.booking_time, bp.timezone) as starts_at,
             public.mentoring_duration_minutes(sv.duration) as minutes
    ) w
   where b.id = p_booking_id;
$$;

revoke all on function public.mentoring_booking_facts(uuid) from public, anon, authenticated;

-- What the Worker needs to provision one leased session. Read AFTER the lease is written, in a
-- statement of its own: a data-modifying CTE's rows are not visible to the rest of its statement.
-- Never the tokens themselves — only whether each exists.
create or replace function public.mentoring_claim_fields(p_session_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
           'session_id', s.id,
           'lease_token', s.lease_token,
           'booking_id', s.booking_id,
           'business_id', s.business_id,
           'mentor_id', s.mentor_id,
           'client_id', s.client_id,
           'mentor_name', coalesce(nullif(pm.full_name, ''), nullif(bp.business_name, ''), nullif(bp.name, '')),
           'client_name', nullif(pc.full_name, ''),
           'provider_meeting_id', s.provider_meeting_id,
           'mentor_participant_id', s.mentor_participant_id,
           'client_participant_id', s.client_participant_id,
           'has_mentor_token', s.mentor_token_sealed is not null,
           'has_client_token', s.client_token_sealed is not null,
           'starts_at', s.starts_at,
           'attempts', s.attempts,
           'last_error', s.last_error)
    from public.mentoring_sessions s
    left join public.profiles pm on pm.id = s.mentor_id
    left join public.profiles pc on pc.id = s.client_id
    left join public.business_profiles bp on bp.id = s.business_id
   where s.id = p_session_id;
$$;

revoke all on function public.mentoring_claim_fields(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. What a signed-in person may ask (GRANT authenticated)
-- ---------------------------------------------------------------------------

-- The join ticket: the caller's own state for one booking, and the caller's own sealed token
-- when — and only when — the session is ready and the window is open.
--
-- Every refusal is the same one-key answer {"state":"unavailable"}: a booking that does not
-- exist, one the caller is no party to, a self-booking, a blocked pair, a banned party and a
-- business without a zone all read alike, so the answer cannot be used to probe which booking
-- ids exist or who booked whom. The other states carry the booking's facts, the scheduled row's
-- id and provider meeting id (null when none; the Worker needs it, the browser never sees it),
-- and never the token of the OTHER role.
create or replace function public.mentoring_join_ticket(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid       uuid := auth.uid();
  v_f         record;
  v_s         record;
  v_role      text;
  v_starts_at timestamptz;
  v_ends_at   timestamptz;
  v_state     text;
  v_token     bytea;
  v_answer    jsonb;
begin
  if v_uid is null or p_booking_id is null then
    return jsonb_build_object('state', 'unavailable');
  end if;

  select * into v_f from public.mentoring_booking_facts(p_booking_id);
  if v_f.booking_id is null then
    return jsonb_build_object('state', 'unavailable');
  end if;

  -- The caller's role, before anything else is looked at: a stranger learns nothing further.
  if v_uid = v_f.client_id then
    v_role := 'client';
  elsif v_uid = v_f.mentor_id then
    v_role := 'mentor';
  else
    return jsonb_build_object('state', 'unavailable');
  end if;

  -- Fail closed: no zone, mentor = client, a banned party, or a block between them. IS DISTINCT
  -- FROM TRUE, never `not`: a NULL refuses too.
  if v_f.eligible is distinct from true then
    return jsonb_build_object('state', 'unavailable');
  end if;

  -- The booking's live session: its one scheduled row. A closed row of an earlier approval no
  -- longer speaks for the booking (see the partial unique index).
  select s.id, s.provision_state, s.starts_at, s.ends_at, s.provider_meeting_id,
         s.mentor_token_sealed, s.client_token_sealed, s.mentor_joined_at, s.client_joined_at
    into v_s
    from public.mentoring_sessions s
   where s.booking_id = v_f.booking_id
     and s.status = 'scheduled';

  -- The row's own clock once it exists (hub_set_timezone keeps future rows in step with the
  -- business's zone); the computed one until then.
  v_starts_at := coalesce(v_s.starts_at, v_f.starts_at);
  v_ends_at   := coalesce(v_s.ends_at, v_f.ends_at);
  v_token     := case v_role when 'mentor' then v_s.mentor_token_sealed else v_s.client_token_sealed end;

  if v_f.booking_status in ('pending', 'rejected', 'cancelled') then
    v_state := 'not_approved';
  elsif v_f.booking_status = 'completed' then
    v_state := 'ended';
  elsif v_f.booking_status is distinct from 'approved' then
    -- Anything else — a NULL included — is no booking to join.
    return jsonb_build_object('state', 'unavailable');
  elsif now() < v_starts_at - interval '10 minutes' then
    v_state := 'too_early';
  elsif now() > v_ends_at + interval '15 minutes' then
    v_state := 'ended';
  elsif v_s.id is not null and v_s.provision_state = 'ready' and v_token is not null then
    v_state := 'ready';
  else
    v_state := 'not_provisioned';
  end if;

  v_answer := jsonb_build_object(
    'state', v_state,
    'role', v_role,
    'session_id', v_s.id,
    'business_id', v_f.business_id,
    'provider_meeting_id', v_s.provider_meeting_id,
    'starts_at', v_starts_at,
    'ends_at', v_ends_at,
    'join_opens_at', v_starts_at - interval '10 minutes',
    'joined_recorded', (case v_role when 'mentor' then v_s.mentor_joined_at else v_s.client_joined_at end) is not null);

  if v_state = 'ready' then
    -- encode() wraps base64 at 76 columns: one clean line here (the Worker's decoder, seal.ts,
    -- strips whitespace too — both sides are defensive).
    v_answer := v_answer || jsonb_build_object('token_sealed', replace(encode(v_token, 'base64'), E'\n', ''));
  end if;

  return v_answer;
end;
$$;

revoke all on function public.mentoring_join_ticket(uuid) from public, anon, authenticated;
grant execute on function public.mentoring_join_ticket(uuid) to authenticated;

-- The caller says they entered the room. Recorded once, for the caller's own role only, and only
-- when the caller's OWN sealed token exists on the booking's scheduled row, the booking is
-- approved and now() is inside [join_opens_at, ends_at + 15 min]. Deliberately NOT
-- provision_state = 'ready': an on-demand join hands one role its token while the row is still
-- 'pending' (the other role's token comes later), and that person did enter the room.
create or replace function public.mentoring_mark_joined(p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid  uuid := auth.uid();
  v_f    record;
  v_s    record;
  v_role text;
begin
  if v_uid is null or p_booking_id is null then
    return false;
  end if;

  select * into v_f from public.mentoring_booking_facts(p_booking_id);
  if v_f.booking_id is null then
    return false;
  end if;
  if v_uid = v_f.client_id then
    v_role := 'client';
  elsif v_uid = v_f.mentor_id then
    v_role := 'mentor';
  else
    return false;
  end if;
  if v_f.eligible is distinct from true or v_f.booking_status is distinct from 'approved' then
    return false;
  end if;

  select s.id, s.starts_at, s.ends_at,
         case v_role when 'mentor' then s.mentor_token_sealed else s.client_token_sealed end as own_token
    into v_s
    from public.mentoring_sessions s
   where s.booking_id = v_f.booking_id
     and s.status = 'scheduled';
  if v_s.id is null or v_s.own_token is null
     or (now() between v_s.starts_at - interval '10 minutes' and v_s.ends_at + interval '15 minutes') is distinct from true then
    return false;
  end if;

  if v_role = 'mentor' then
    update public.mentoring_sessions s
       set mentor_joined_at = coalesce(s.mentor_joined_at, now()), updated_at = now()
     where s.id = v_s.id;
  else
    update public.mentoring_sessions s
       set client_joined_at = coalesce(s.client_joined_at, now()), updated_at = now()
     where s.id = v_s.id;
  end if;
  return found;
end;
$$;

revoke all on function public.mentoring_mark_joined(uuid) from public, anon, authenticated;
grant execute on function public.mentoring_mark_joined(uuid) to authenticated;

-- The caller's sessions from three hours ago to three days ahead, as customer or as owner:
-- enough for a "next sessions" list and a "join now" button. Never a token or a participant id.
-- business_id is for the Worker (its pilot filter); the Worker strips it before answering.
create or replace function public.mentoring_upcoming()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with mine as (
    -- Bookings by day first (the partial index), the exact instant below: a local day is at
    -- most one UTC day away from its instant.
    select b.id, 'client'::text as role
      from public.bookings b
     where b.user_id = auth.uid()
       and b.status = 'approved'
       and b.booking_date between ((now() - interval '3 hours') at time zone 'UTC')::date - 1
                              and ((now() + interval '72 hours') at time zone 'UTC')::date + 1
    union all
    select b.id, 'mentor'::text
      from public.business_profiles bp
      join public.bookings b on b.business_id = bp.id
     where bp.owner_id = auth.uid()
       and b.status = 'approved'
       and b.booking_date between ((now() - interval '3 hours') at time zone 'UTC')::date - 1
                              and ((now() + interval '72 hours') at time zone 'UTC')::date + 1
  ),
  listed as (
    select m.id as booking_id,
           m.role,
           f.business_id,
           coalesce(s.starts_at, f.starts_at) as starts_at,
           coalesce(s.ends_at, f.ends_at) as ends_at,
           s.status as session_status,
           case m.role
             when 'client' then coalesce(nullif(bp.business_name, ''), bp.name)
             else pc.full_name
           end as counterpart_name
      from mine m
      cross join lateral public.mentoring_booking_facts(m.id) f
      left join public.mentoring_sessions s on s.booking_id = m.id and s.status = 'scheduled'
      left join public.business_profiles bp on bp.id = f.business_id
      left join public.profiles pc on pc.id = f.client_id
     where auth.uid() is not null
       and f.eligible
       and coalesce(s.starts_at, f.starts_at) between now() - interval '3 hours' and now() + interval '72 hours'
     order by coalesce(s.starts_at, f.starts_at), m.id
     limit 200
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'booking_id', l.booking_id,
           'business_id', l.business_id,
           'role', l.role,
           'starts_at', l.starts_at,
           'ends_at', l.ends_at,
           'join_opens_at', l.starts_at - interval '10 minutes',
           'status', l.session_status,
           'counterpart_name', l.counterpart_name) order by l.starts_at, l.booking_id), '[]'::jsonb)
    from listed l;
$$;

revoke all on function public.mentoring_upcoming() from public, anon, authenticated;
grant execute on function public.mentoring_upcoming() to authenticated;

-- The owner sets the zone of their business (hub_require_business(): the caller's own business,
-- never an id from the browser). Sessions that have not started yet are re-read in the new zone;
-- past and running ones keep the instant they were held at.
create or replace function public.hub_set_timezone(p_time_zone text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_business_id uuid := public.hub_require_business();
  v_zone        text := btrim(coalesce(p_time_zone, ''));
begin
  -- The per-user fixed-window throttle the community RPCs use, at the Worker's own figure (10
  -- an hour): it holds when the Worker is bypassed and PostgREST is called directly.
  perform public.community_rate_limit('mentoring.timezone', 10, 3600);

  if v_zone = '' or char_length(v_zone) > 64
     or not exists (select 1 from pg_timezone_names z where z.name = v_zone) then
    perform public.mentoring_refuse(400, 'timezone_invalid', 'mentoring: unknown time zone');
  end if;

  update public.business_profiles bp
     set timezone = v_zone, updated_at = now()
   where bp.id = v_business_id;

  update public.mentoring_sessions s
     set starts_at = public.mentoring_starts_at(b.booking_date, b.booking_time, v_zone),
         ends_at   = public.mentoring_starts_at(b.booking_date, b.booking_time, v_zone)
                     + make_interval(mins => s.duration_minutes),
         time_zone = v_zone,
         updated_at = now()
    from public.bookings b
   where b.id = s.booking_id
     and s.business_id = v_business_id
     and s.status = 'scheduled'
     and s.starts_at > now();
end;
$$;

revoke all on function public.hub_set_timezone(text) from public, anon, authenticated;
grant execute on function public.hub_set_timezone(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. What only the Worker's jobs do (GRANT service_role)
-- ---------------------------------------------------------------------------

-- Materialize: a session row for every approved booking that starts within the horizon (and up
-- to 30 minutes ago), for businesses with a zone, between two different unblocked people.
-- Idempotent: ON CONFLICT on the scheduled-row index DO NOTHING, and bookings that already have
-- a scheduled row are not candidates, so the limit counts rows that will be inserted. A booking
-- whose earlier session was closed (withdrawn, then approved again) gets a fresh row. Returns how
-- many were inserted.
create or replace function public.mentoring_materialize_due(p_horizon_hours integer, p_business_ids uuid[], p_limit integer)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_horizon interval := make_interval(hours => least(168, greatest(1, coalesce(p_horizon_hours, 48))));
  v_limit   integer  := least(1000, greatest(1, coalesce(p_limit, 200)));
  v_count   integer;
begin
  insert into public.mentoring_sessions
    (booking_id, business_id, mentor_id, client_id, starts_at, ends_at, time_zone, duration_minutes)
  select f.booking_id, f.business_id, f.mentor_id, f.client_id, f.starts_at, f.ends_at, f.time_zone, f.duration_minutes
    from public.bookings b
    cross join lateral public.mentoring_booking_facts(b.id) f
   where b.status = 'approved'
     and b.booking_date between ((now() - interval '30 minutes') at time zone 'UTC')::date - 1
                            and ((now() + v_horizon) at time zone 'UTC')::date + 1
     and (p_business_ids is null or b.business_id = any (p_business_ids))
     and not exists (select 1 from public.mentoring_sessions s where s.booking_id = b.id and s.status = 'scheduled')
     and f.eligible
     and f.starts_at between now() - interval '30 minutes' and now() + v_horizon
   order by f.starts_at, b.id
   limit v_limit
  on conflict (booking_id) where status = 'scheduled' do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.mentoring_materialize_due(integer, uuid[], integer) from public, anon, authenticated;
grant execute on function public.mentoring_materialize_due(integer, uuid[], integer) to service_role;

-- Provision claim: lease the sessions whose provisioning is due. SKIP LOCKED so two Workers
-- running the job never hand out the same row; the lease outlives this transaction so a row
-- in flight is not claimed again until the lease expires. Sessions already over (the ticket
-- stopped handing out tokens at ends_at + 15 min) and sessions whose booking is no longer
-- approved (withdrawn, rejected, completed, deleted) are stepped over and left to the closing
-- scanner: provisioning them would spend provider budget on a room nobody may join.
create or replace function public.mentoring_provision_claim(p_limit integer, p_lease_seconds integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_limit integer  := least(500, greatest(1, coalesce(p_limit, 50)));
  v_lease interval := make_interval(secs => least(600, greatest(5, coalesce(p_lease_seconds, 60))));
  v_ids   uuid[];
  v_out   jsonb;
begin
  with picked as (
    select s.id
      from public.mentoring_sessions s
     where s.status = 'scheduled'
       and s.provision_state = 'pending'
       and s.next_attempt_at <= now()
       and (s.lease_until is null or s.lease_until < now())
       and s.ends_at + interval '15 minutes' > now()
       and exists (select 1 from public.bookings b where b.id = s.booking_id and b.status = 'approved')
     order by s.starts_at
     limit v_limit
       for update skip locked
  ),
  leased as (
    update public.mentoring_sessions s
       set lease_token = gen_random_uuid(),
           lease_until = now() + v_lease,
           attempts = s.attempts + 1,
           updated_at = now()
      from picked
     where s.id = picked.id
    returning s.id
  )
  select array_agg(id) into v_ids from leased;

  select coalesce(jsonb_agg(public.mentoring_claim_fields(s.id) order by s.starts_at, s.id), '[]'::jsonb)
    into v_out
    from public.mentoring_sessions s
   where s.id = any (coalesce(v_ids, '{}'::uuid[]));
  return v_out;
end;
$$;

revoke all on function public.mentoring_provision_claim(integer, integer) from public, anon, authenticated;
grant execute on function public.mentoring_provision_claim(integer, integer) to service_role;

-- On-demand claim: a person is at the door and the scanner has not provisioned yet. Everything
-- the join ticket checks is checked again here, server-side, for the user the Worker names;
-- the row is created if the scanner has not reached it. A row another request is provisioning
-- right now answers "busy" (the Worker says PREPARING, retry in a moment). A row the scanner gave
-- up on ("failed") is tried once more for the person waiting: the Worker's limiter and budget
-- bound how often that can happen.
create or replace function public.mentoring_on_demand_claim(p_user_id uuid, p_booking_id uuid, p_lease_seconds integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_f     record;
  v_s     record;
  v_role  text;
  v_lease interval := make_interval(secs => least(600, greatest(5, coalesce(p_lease_seconds, 60))));
begin
  if p_user_id is null or p_booking_id is null then
    return jsonb_build_object('state', 'unavailable');
  end if;

  select * into v_f from public.mentoring_booking_facts(p_booking_id);
  if v_f.booking_id is null or v_f.booking_status is distinct from 'approved' or v_f.eligible is distinct from true then
    return jsonb_build_object('state', 'unavailable');
  end if;
  if p_user_id = v_f.client_id then
    v_role := 'client';
  elsif p_user_id = v_f.mentor_id then
    v_role := 'mentor';
  else
    return jsonb_build_object('state', 'unavailable');
  end if;

  -- The booking's live session: its one scheduled row (a closed one no longer counts).
  select s.id, s.status, s.provision_state, s.starts_at, s.ends_at, s.lease_until
    into v_s
    from public.mentoring_sessions s
   where s.booking_id = v_f.booking_id
     and s.status = 'scheduled'
     for update;

  if v_s.id is null then
    -- No row yet: only a booking inside its window earns one here.
    if (now() between v_f.starts_at - interval '10 minutes' and v_f.ends_at + interval '15 minutes') is distinct from true then
      return jsonb_build_object('state', 'unavailable');
    end if;
    insert into public.mentoring_sessions
      (booking_id, business_id, mentor_id, client_id, starts_at, ends_at, time_zone, duration_minutes)
    values (v_f.booking_id, v_f.business_id, v_f.mentor_id, v_f.client_id, v_f.starts_at, v_f.ends_at,
            v_f.time_zone, v_f.duration_minutes)
    on conflict (booking_id) where status = 'scheduled' do nothing;
    select s.id, s.status, s.provision_state, s.starts_at, s.ends_at, s.lease_until
      into v_s
      from public.mentoring_sessions s
     where s.booking_id = v_f.booking_id
       and s.status = 'scheduled'
       for update;
  end if;

  if v_s.id is null or v_s.status is distinct from 'scheduled'
     or (now() between v_s.starts_at - interval '10 minutes' and v_s.ends_at + interval '15 minutes') is distinct from true then
    return jsonb_build_object('state', 'unavailable');
  end if;
  if v_s.provision_state = 'ready' then
    return jsonb_build_object('state', 'ready');
  end if;
  if v_s.lease_until is not null and v_s.lease_until >= now() then
    return jsonb_build_object('state', 'busy');
  end if;

  update public.mentoring_sessions s
     set lease_token = gen_random_uuid(),
         lease_until = now() + v_lease,
         attempts = s.attempts + 1,
         provision_state = 'pending',
         updated_at = now()
   where s.id = v_s.id;

  return jsonb_build_object('state', 'claimed', 'role', v_role) || public.mentoring_claim_fields(v_s.id);
end;
$$;

revoke all on function public.mentoring_on_demand_claim(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.mentoring_on_demand_claim(uuid, uuid, integer) to service_role;

-- Provision record: the Worker reports what it created at the provider, under its lease. The
-- meeting id is written once; a different one is refused (the Worker then deactivates the
-- meeting it created). A role's participant id and SEALED token arrive together. The session is
-- ready — and the lease released — once the meeting and both tokens are there. p_release_lease
-- releases the lease after a step that succeeded even when the row is not ready yet: the
-- on-demand path mints ONE role and is done, and the other party at the door (or the scanner)
-- must be able to mint the missing role at once instead of waiting the lease out. The scanner
-- keeps its lease across its own steps (the default). A record with NOTHING to record and
-- p_release_lease is a give-back (the on-demand path's mint limit or the platform budget refused
-- AFTER the claim, before any provider call): the lease is released and the attempt the claim
-- counted is refunded, so the row is as the claim found it. False means "not your lease" (or no
-- longer a scheduled session); malformed input raises.
-- The six-argument draft of this function is dropped first, so no overload with the project's
-- default grants (anon/authenticated) can remain beside this one.
drop function if exists public.mentoring_provision_record(uuid, uuid, text, text, text, text);
create or replace function public.mentoring_provision_record(
  p_session_id uuid, p_lease uuid, p_meeting_id text, p_role text, p_participant_id text, p_token_sealed text,
  p_release_lease boolean default false)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_s           public.mentoring_sessions%rowtype;
  v_meeting     text := nullif(btrim(coalesce(p_meeting_id, '')), '');
  v_participant text := nullif(btrim(coalesce(p_participant_id, '')), '');
  v_token       bytea;
begin
  if p_session_id is null or p_lease is null then
    return false;
  end if;

  select * into v_s from public.mentoring_sessions s where s.id = p_session_id for update;
  if v_s.id is null or v_s.lease_token is distinct from p_lease or v_s.status is distinct from 'scheduled' then
    return false;
  end if;

  if v_meeting is not null then
    if v_s.provider_meeting_id is not null and v_s.provider_meeting_id <> v_meeting then
      return false;
    end if;
    v_s.provider_meeting_id := v_meeting;
  end if;

  if p_role is not null then
    if p_role not in ('mentor', 'client') then
      raise exception 'mentoring: unknown role %', p_role using errcode = '22023';
    end if;
    if v_participant is null or nullif(btrim(coalesce(p_token_sealed, '')), '') is null then
      raise exception 'mentoring: a participant needs an id and a sealed token' using errcode = '22023';
    end if;
    v_token := decode(regexp_replace(p_token_sealed, '\s', '', 'g'), 'base64');
    if octet_length(v_token) = 0 then
      raise exception 'mentoring: an empty sealed token' using errcode = '22023';
    end if;
    if p_role = 'mentor' then
      v_s.mentor_participant_id := v_participant;
      v_s.mentor_token_sealed := v_token;
    else
      v_s.client_participant_id := v_participant;
      v_s.client_token_sealed := v_token;
    end if;
    v_s.tokens_issued_at := now();
  end if;

  if v_s.provider_meeting_id is not null and v_s.mentor_token_sealed is not null and v_s.client_token_sealed is not null then
    v_s.provision_state := 'ready';
    v_s.lease_token := null;
    v_s.lease_until := null;
    v_s.last_error := null;
  end if;
  if coalesce(p_release_lease, false) then
    v_s.lease_token := null;
    v_s.lease_until := null;
    -- A give-back: nothing was recorded, so no provider call was made under this lease, and the
    -- attempt the claim counted is handed back — a party retrying against its mint limit must
    -- not walk the row towards 'failed' (provision_fail parks it at eight attempts).
    if v_meeting is null and p_role is null then
      v_s.attempts := greatest(0, v_s.attempts - 1);
    end if;
  end if;

  update public.mentoring_sessions s
     set provider_meeting_id = v_s.provider_meeting_id,
         mentor_participant_id = v_s.mentor_participant_id,
         mentor_token_sealed = v_s.mentor_token_sealed,
         client_participant_id = v_s.client_participant_id,
         client_token_sealed = v_s.client_token_sealed,
         tokens_issued_at = v_s.tokens_issued_at,
         provision_state = v_s.provision_state,
         attempts = v_s.attempts,
         lease_token = v_s.lease_token,
         lease_until = v_s.lease_until,
         last_error = v_s.last_error,
         updated_at = now()
   where s.id = v_s.id;
  return true;
end;
$$;

revoke all on function public.mentoring_provision_record(uuid, uuid, text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.mentoring_provision_record(uuid, uuid, text, text, text, text, boolean) to service_role;

-- Provision fail: back off, remember a short code (never the provider's message), release the
-- lease. Terminal — or the eighth failure (the claim counted the attempt, so `attempts >= 8` at
-- the failing call) — parks the row as failed; on_demand_claim may still try once more for a
-- person waiting. A lease that is not the caller's changes nothing.
create or replace function public.mentoring_provision_fail(
  p_session_id uuid, p_lease uuid, p_retry_after_seconds integer, p_code text, p_terminal boolean)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.mentoring_sessions s
     set next_attempt_at = now() + make_interval(secs => least(86400, greatest(1, coalesce(p_retry_after_seconds, 60)))),
         last_error = left(regexp_replace(coalesce(p_code, 'unknown'), '[^A-Za-z0-9_.:-]', '', 'g'), 64),
         lease_token = null,
         lease_until = null,
         provision_state = case when coalesce(p_terminal, false) or s.attempts >= 8 then 'failed' else s.provision_state end,
         updated_at = now()
   where s.id = p_session_id
     and p_lease is not null
     and s.lease_token = p_lease;
end;
$$;

revoke all on function public.mentoring_provision_fail(uuid, uuid, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.mentoring_provision_fail(uuid, uuid, integer, text, boolean) to service_role;

-- Close claim, in three steps. (1) What is due: over for 30 minutes, or its booking withdrawn or
-- deleted. (2) What the provider never heard of — no meeting was created — is closed here as
-- 'unused'. (3) EVERY row with a meeting, joined or not, is leased and returned so the Worker
-- deactivates the meeting and reports back: a token that was handed out, or merely stored,
-- must never be able to open the room later, and only the provider can make sure of that.
create or replace function public.mentoring_close_claim(p_limit integer, p_lease_seconds integer)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_limit integer  := least(500, greatest(1, coalesce(p_limit, 50)));
  v_lease interval := make_interval(secs => least(600, greatest(5, coalesce(p_lease_seconds, 60))));
  v_ids   uuid[];
  v_out   jsonb;
begin
  update public.mentoring_sessions s
     set close_state = 'pending', updated_at = now()
   where s.close_state = 'none'
     and s.status = 'scheduled'
     and (now() > s.ends_at + interval '30 minutes'
          or s.booking_id is null
          or exists (select 1 from public.bookings b
                      where b.id = s.booking_id and b.status in ('cancelled', 'rejected')));

  update public.mentoring_sessions s
     set close_state = 'done', status = 'closed', closed_at = now(), close_reason = 'unused',
         lease_token = null, lease_until = null, updated_at = now()
   where s.close_state = 'pending'
     and s.provider_meeting_id is null;

  with picked as (
    select s.id
      from public.mentoring_sessions s
     where s.close_state = 'pending'
       and (s.lease_until is null or s.lease_until < now())
     order by s.ends_at, s.id
     limit v_limit
       for update skip locked
  ),
  leased as (
    update public.mentoring_sessions s
       set lease_token = gen_random_uuid(), lease_until = now() + v_lease, updated_at = now()
      from picked
     where s.id = picked.id
    returning s.id
  )
  select array_agg(id) into v_ids from leased;

  select coalesce(jsonb_agg(jsonb_build_object(
           'session_id', s.id,
           'lease_token', s.lease_token,
           'provider_meeting_id', s.provider_meeting_id) order by s.ends_at, s.id), '[]'::jsonb)
    into v_out
    from public.mentoring_sessions s
   where s.id = any (coalesce(v_ids, '{}'::uuid[]));
  return v_out;
end;
$$;

revoke all on function public.mentoring_close_claim(integer, integer) from public, anon, authenticated;
grant execute on function public.mentoring_close_claim(integer, integer) to service_role;

-- Close record: done when the provider confirmed; otherwise the lease is released and the row
-- stays pending for the next tick.
create or replace function public.mentoring_close_record(p_session_id uuid, p_lease uuid, p_ok boolean)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update public.mentoring_sessions s
     set close_state  = case when coalesce(p_ok, false) then 'done' else s.close_state end,
         status       = case when coalesce(p_ok, false) then 'closed' else s.status end,
         closed_at    = case when coalesce(p_ok, false) then now() else s.closed_at end,
         close_reason = case when coalesce(p_ok, false) then 'ended' else s.close_reason end,
         lease_token  = null,
         lease_until  = null,
         updated_at   = now()
   where s.id = p_session_id
     and p_lease is not null
     and s.lease_token = p_lease
     and s.close_state = 'pending';
end;
$$;

revoke all on function public.mentoring_close_record(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.mentoring_close_record(uuid, uuid, boolean) to service_role;

notify pgrst, 'reload schema';
