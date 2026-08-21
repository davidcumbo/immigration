-- Community Management — event contributions.
--
-- The flow this implements, end to end:
--
--   1. An organizer marks an event as collecting contributions and fixes ONE
--      currency for it. Events without that flag keep today's instant
--      registration, unchanged.
--   2. A member asking to take part in such an event declares the amount they
--      will contribute. Their registration is created as 'pendente' — it is a
--      *request*, not a participation.
--   3. A leader/organizer reviews the request and sees the declared amount.
--      Approving it confirms both: the member becomes 'inscrito' (and only then
--      gets a QR credential) and the amount is written into the contributions
--      ledger as confirmed, stamped with who confirmed it and when.
--   4. Event and community financial figures are read from that ledger.
--
-- Money semantics: a contribution row means "a leader states this amount was
-- contributed". The platform never processes the payment and must never imply
-- that it did. Correcting a mistake is a void + re-confirm, never an edit —
-- the amount, currency, event and member of a confirmed row are immutable.

-- ---------------------------------------------------------------------------
-- 1. Event-level contribution settings
-- ---------------------------------------------------------------------------

alter table public.events
  add column if not exists contributions_enabled boolean not null default false,
  add column if not exists contribution_currency text references public.financial_currencies(code);

-- A collecting event must name its currency, and an event that collects nothing
-- must not carry one. This is what makes a per-event total a single-currency sum.
alter table public.events drop constraint if exists events_contribution_currency_valid;
alter table public.events add constraint events_contribution_currency_valid check (
  (contributions_enabled and contribution_currency is not null)
  or (not contributions_enabled and contribution_currency is null)
);

-- ---------------------------------------------------------------------------
-- 2. Participation requests
-- ---------------------------------------------------------------------------

-- 'pendente'  — requested, awaiting review. Not a participant yet.
-- 'rejeitado' — request refused. Terminal, and frees the capacity slot.
alter table public.event_participants drop constraint if exists event_participants_status_check;
alter table public.event_participants add constraint event_participants_status_check check (
  status in ('pendente', 'inscrito', 'presente', 'cancelou', 'nao_compareceu', 'rejeitado')
);

-- The amount the member pledged when requesting. It is an *input to review*, not
-- a financial record: nothing reads it for totals once the request is decided.
alter table public.event_participants
  add column if not exists contribution_declared numeric(14, 2)
    check (contribution_declared is null
           or (contribution_declared > 0 and contribution_declared <= 999999999.99));

create index if not exists idx_event_participants_event_status
  on public.event_participants (event_id, status);

-- Statuses that occupy a seat. 'rejeitado' joins 'cancelou' in freeing one, so
-- the existing participant_count stays truthful now that requests can be refused.
create or replace function public.sync_event_participant_count()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_released constant text[] := array['cancelou', 'rejeitado'];
begin
  if tg_op = 'INSERT' then
    if not (new.status = any(v_released)) then
      update public.events set participant_count = participant_count + 1 where id = new.event_id;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.status = any(v_released) and not (old.status = any(v_released)) then
      update public.events set participant_count = greatest(participant_count - 1, 0) where id = new.event_id;
    elsif old.status = any(v_released) and not (new.status = any(v_released)) then
      update public.events set participant_count = participant_count + 1 where id = new.event_id;
    end if;
    return new;
  end if;

  return new;
end;
$$;

-- A request that was never approved must not be checkable-in, and a refused one
-- must stay refused. The previous version only blocked 'presente'/'cancelou'.
create or replace function public.checkin_participant(
  p_registration_id uuid,
  p_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row public.event_participants%rowtype;
  v_organizer_id uuid;
  v_country_id uuid;
  v_city text;
  v_caller_platform_role text;
  v_caller_leadership_country uuid;
begin
  select ep.* into v_row from public.event_participants ep where ep.id = p_registration_id for update;
  if not found then
    raise exception 'Inscrição não encontrada' using errcode = 'P0002';
  end if;

  select organizer_id, country_id, city into v_organizer_id, v_country_id, v_city
  from public.events where id = v_row.event_id;

  select platform_role, leadership_country_id
  into v_caller_platform_role, v_caller_leadership_country
  from public.profiles where id = (select auth.uid());

  if not (
    (select public.is_admin())
    or (select auth.uid()) = v_organizer_id
    or public.community_is_organizer_of(v_row.event_id)
    or (v_caller_platform_role = 'leader' and v_caller_leadership_country = v_country_id)
    or (v_caller_platform_role = 'coordinator'
        and public.community_can('community.attendance.read', v_country_id, v_city, v_row.event_id))
  ) then
    raise exception 'Sem permissão para fazer check-in neste evento' using errcode = '42501';
  end if;

  if p_code is not null and p_code <> v_row.qr_code then
    raise exception 'Código QR inválido' using errcode = '22023';
  end if;

  if v_row.status = 'presente' then
    raise exception 'Este código já foi utilizado' using errcode = 'P0001';
  end if;

  if v_row.status = 'cancelou' then
    raise exception 'Esta inscrição foi cancelada' using errcode = 'P0001';
  end if;

  if v_row.status = 'pendente' then
    raise exception 'Esta participação ainda não foi aceite' using errcode = 'P0001';
  end if;

  if v_row.status = 'rejeitado' then
    raise exception 'Esta participação foi recusada' using errcode = 'P0001';
  end if;

  update public.event_participants
  set status = 'presente', checkin_at = now(), checkin_by = (select auth.uid())
  where id = p_registration_id;

  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. The contributions ledger
-- ---------------------------------------------------------------------------

-- One row per confirmed contribution. ON DELETE RESTRICT on both foreign keys is
-- deliberate: a financial record must not disappear because an event or a
-- profile was removed. country_id/city are snapshotted at confirmation time so
-- scope checks and history stay stable even if the event is later edited.
create table if not exists public.community_contributions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  registration_id uuid references public.event_participants(id) on delete set null,
  amount numeric(14, 2) not null check (amount > 0 and amount <= 999999999.99),
  currency text not null references public.financial_currencies(code),
  status text not null default 'confirmed' check (status in ('confirmed', 'voided')),
  country_id uuid not null,
  city text,
  city_key text generated always as (public.community_city_key(city)) stored,
  declared_at timestamptz,
  confirmed_by uuid references public.profiles(id) on delete set null,
  confirmed_at timestamptz not null default now(),
  voided_by uuid references public.profiles(id) on delete set null,
  voided_at timestamptz,
  void_reason text,
  note text,
  created_at timestamptz not null default now(),
  constraint community_contributions_void_consistent check (
    (status = 'confirmed' and voided_at is null and voided_by is null and void_reason is null)
    or (status = 'voided' and voided_at is not null)
  )
);

-- A member has at most ONE live contribution per event. A correction voids the
-- old row first, which is what makes double-counting impossible.
create unique index if not exists uq_community_contribution_live
  on public.community_contributions (event_id, user_id)
  where status = 'confirmed';

create index if not exists idx_community_contrib_event
  on public.community_contributions (event_id, status);
create index if not exists idx_community_contrib_country_confirmed
  on public.community_contributions (country_id, status, confirmed_at desc);
create index if not exists idx_community_contrib_country_city_confirmed
  on public.community_contributions (country_id, city_key, status, confirmed_at desc);
create index if not exists idx_community_contrib_user
  on public.community_contributions (user_id, status);
create index if not exists idx_community_contrib_confirmed_by
  on public.community_contributions (confirmed_by);

-- Immutable except for voiding. Amount, currency, event, member and the
-- confirmation stamp can never be rewritten — a mistake is corrected by voiding
-- and confirming a fresh row, so the ledger keeps the whole history.
create or replace function public.community_contribution_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Contributions are append-only: delete is not allowed'
      using errcode = '42501';
  end if;

  if new.event_id is distinct from old.event_id
     or new.user_id is distinct from old.user_id
     or new.amount is distinct from old.amount
     or new.currency is distinct from old.currency
     or new.confirmed_at is distinct from old.confirmed_at
     or new.confirmed_by is distinct from old.confirmed_by
     or new.country_id is distinct from old.country_id
     or new.created_at is distinct from old.created_at then
    raise exception 'Confirmed contributions are immutable: void and re-confirm instead'
      using errcode = '42501';
  end if;

  if old.status = 'voided' then
    raise exception 'A voided contribution cannot be changed' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_community_contribution_immutable on public.community_contributions;
create trigger trg_community_contribution_immutable
  before update or delete on public.community_contributions
  for each row execute function public.community_contribution_immutable();

-- Trigger bodies must not be published as PostgREST endpoints (same rule as
-- 20260821160000_community_execute_least_privilege).
revoke all on function public.community_contribution_immutable() from public, anon, authenticated;
revoke all on function public.sync_event_participant_count() from public, anon, authenticated;

alter table public.community_contributions enable row level security;

-- No privileges for anonymous callers, and no write privileges for anyone:
-- every mutation goes through a vetted SECURITY DEFINER RPC below.
revoke all on public.community_contributions from anon, authenticated;
grant select on public.community_contributions to authenticated;

-- A member always sees their own contributions; leaders see everything inside
-- the scope they hold community.contributions.read for.
drop policy if exists community_contributions_select on public.community_contributions;
create policy community_contributions_select on public.community_contributions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.community_can('community.contributions.read', country_id, city, event_id)
  );

-- ---------------------------------------------------------------------------
-- 4. Permission matrix — add the write side of contributions
-- ---------------------------------------------------------------------------

-- Mirrored by src/lib/communityPermissions.ts. Organizers get manage because
-- reviewing their own event's requests is the job; Members never do.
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
      'community.contributions.read','community.contributions.manage',
      'community.communications.send','community.incidents.read',
      'community.incidents.manage','community.reports.read','community.reports.create',
      'community.audit.read','community.admin.override'
    )
    when 'country_leader' then p_permission in (
      'community.dashboard.read','community.members.read','community.members.manage',
      'community.team.read','community.organizers.assign','community.city_leaders.assign',
      'community.events.read','community.attendance.read',
      'community.contributions.read','community.contributions.manage',
      'community.communications.send','community.incidents.read','community.incidents.manage',
      'community.reports.read','community.reports.create','community.audit.read'
    )
    when 'city_leader' then p_permission in (
      'community.dashboard.read','community.members.read','community.members.manage',
      'community.team.read','community.organizers.assign','community.events.read',
      'community.attendance.read','community.contributions.read','community.contributions.manage',
      'community.communications.send','community.incidents.read','community.incidents.manage',
      'community.reports.read','community.reports.create','community.audit.read'
    )
    when 'organizer' then p_permission in (
      'community.dashboard.read','community.members.read','community.events.read',
      'community.attendance.read','community.contributions.read','community.contributions.manage',
      'community.communications.send'
    )
    else false
  end;
$$;

-- Not an endpoint: 20260821160000_community_execute_least_privilege revoked this
-- from every session role. CREATE OR REPLACE keeps the existing ACL, but the
-- revoke is repeated so this file is correct if replayed onto a fresh database.
revoke all on function public.community_role_grants(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Member-facing: request participation (with a pledge when required)
-- ---------------------------------------------------------------------------

-- Replaces the single-argument version. Events that do not collect keep the old
-- behaviour exactly; collecting events require a pledge and produce a request.
drop function if exists public.register_for_event(uuid);
drop function if exists public.register_for_event(uuid, numeric);

create or replace function public.register_for_event(
  p_event_id uuid,
  p_contribution numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_event record;
  v_registration_id uuid;
  v_code text;
  v_status text;
  v_amount numeric(14, 2);
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  select id, max_participants, participant_count, contributions_enabled, contribution_currency
    into v_event
    from public.events where id = p_event_id for update;

  if not found then
    raise exception 'Evento não encontrado' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.event_participants
     where event_id = p_event_id
       and user_id = (select auth.uid())
       and status not in ('cancelou', 'rejeitado')
  ) then
    raise exception 'Já está inscrito neste evento' using errcode = '23505';
  end if;

  if v_event.max_participants is not null and v_event.participant_count >= v_event.max_participants then
    raise exception 'Este evento já atingiu o número máximo de participantes' using errcode = 'P0001';
  end if;

  if v_event.contributions_enabled then
    -- Rate limited separately from ordinary registration: a pledge creates work
    -- for a human reviewer, so request spam is the abuse worth bounding.
    perform public.community_rate_limit('contribution_request', 10, 3600);

    v_amount := round(p_contribution, 2);
    if v_amount is null or v_amount <= 0 or v_amount > 999999999.99 then
      raise exception 'Indique um valor de contribuição válido' using errcode = '22023';
    end if;
    v_status := 'pendente';
  else
    -- A pledge sent to an event that does not collect is ignored, never stored.
    v_amount := null;
    v_status := 'inscrito';
  end if;

  -- qr_code is NOT NULL, so a row always carries one. On a pending request that
  -- value is not a usable credential: my_event_qr() only returns it for
  -- 'inscrito', the column is not directly readable, check-in refuses a pending
  -- row, and approval rotates the secret before the member can ever see it.
  insert into public.event_participants (event_id, user_id, status, contribution_declared, qr_code)
  values (
    p_event_id,
    (select auth.uid()),
    v_status,
    v_amount,
    encode(extensions.gen_random_bytes(16), 'hex')
  )
  on conflict (event_id, user_id) do update set
    status = excluded.status,
    contribution_declared = excluded.contribution_declared,
    qr_code = excluded.qr_code,
    registered_at = now(),
    checkin_at = null,
    checkin_by = null
  returning id, qr_code into v_registration_id, v_code;

  return jsonb_build_object(
    'registration_id', v_registration_id,
    -- Withheld until the request is approved.
    'code', case when v_status = 'inscrito' then v_code end,
    'status', v_status
  );
end;
$$;

revoke all on function public.register_for_event(uuid, numeric) from public, anon;
grant execute on function public.register_for_event(uuid, numeric) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Leader-facing: review a request (approve confirms the contribution)
-- ---------------------------------------------------------------------------

create or replace function public.community_review_participation(
  p_registration_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_reg record;
  v_event record;
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_contribution_id uuid;
  v_code text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_decision not in ('approve', 'reject') then
    raise exception 'Decisão inválida' using errcode = '22023';
  end if;

  if v_note is not null and length(v_note) > 500 then
    raise exception 'Nota demasiado longa' using errcode = '22023';
  end if;

  select ep.* into v_reg
    from public.event_participants ep
   where ep.id = p_registration_id
   for update;

  if not found then
    raise exception 'Not authorized' using errcode = '42501';  -- never confirm existence
  end if;

  select e.id, e.country_id, e.city, e.contributions_enabled, e.contribution_currency
    into v_event
    from public.events e where e.id = v_reg.event_id;

  if not public.community_can('community.contributions.manage',
                              v_event.country_id, v_event.city, v_event.id) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_reg.user_id, 'participation_review',
      p_registration_id, v_event.country_id, v_event.city, v_event.id);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform public.community_rate_limit('participation_review', 200, 3600);

  if v_reg.status <> 'pendente' then
    raise exception 'Este pedido já foi decidido' using errcode = 'P0001';
  end if;

  if v_decision = 'reject' then
    update public.event_participants
       set status = 'rejeitado'
     where id = p_registration_id;

    perform public.community_audit_write(
      'participation_rejected', 'success', v_reg.user_id, 'participation_review',
      p_registration_id, v_event.country_id, v_event.city, v_event.id,
      jsonb_build_object('status', 'pendente', 'declared', v_reg.contribution_declared),
      jsonb_build_object('status', 'rejeitado', 'note', v_note));

    return jsonb_build_object('ok', true, 'status', 'rejeitado');
  end if;

  -- Approve: the member becomes a participant and only now gets a QR credential.
  v_code := encode(extensions.gen_random_bytes(16), 'hex');
  update public.event_participants
     set status = 'inscrito',
         qr_code = v_code
   where id = p_registration_id;

  -- ...and the pledge becomes a confirmed contribution. Amount comes from the
  -- stored request and currency from the event — neither is ever taken from the
  -- caller, so a reviewer cannot alter what the member pledged.
  if v_event.contributions_enabled and v_reg.contribution_declared is not null then
    insert into public.community_contributions (
      event_id, user_id, registration_id, amount, currency,
      country_id, city, declared_at, confirmed_by, note
    ) values (
      v_event.id, v_reg.user_id, p_registration_id,
      v_reg.contribution_declared, v_event.contribution_currency,
      v_event.country_id, v_event.city, v_reg.registered_at, auth.uid(), v_note
    )
    returning id into v_contribution_id;
  end if;

  perform public.community_audit_write(
    'participation_approved', 'success', v_reg.user_id, 'participation_review',
    p_registration_id, v_event.country_id, v_event.city, v_event.id,
    jsonb_build_object('status', 'pendente'),
    jsonb_build_object('status', 'inscrito',
                       'contribution_id', v_contribution_id,
                       'amount', v_reg.contribution_declared,
                       'currency', v_event.contribution_currency));

  return jsonb_build_object('ok', true, 'status', 'inscrito', 'contribution_id', v_contribution_id);
end;
$$;

revoke all on function public.community_review_participation(uuid, text, text) from public, anon;
grant execute on function public.community_review_participation(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Correction path: void a confirmed contribution
-- ---------------------------------------------------------------------------

create or replace function public.community_void_contribution(
  p_contribution_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row record;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  if v_reason is null or length(v_reason) > 500 then
    raise exception 'Indique o motivo da anulação' using errcode = '22023';
  end if;

  select * into v_row from public.community_contributions
   where id = p_contribution_id for update;

  if not found then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if not public.community_can('community.contributions.manage',
                              v_row.country_id, v_row.city, v_row.event_id) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', v_row.user_id, 'contribution_void',
      p_contribution_id, v_row.country_id, v_row.city, v_row.event_id);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  if v_row.status <> 'confirmed' then
    raise exception 'Esta contribuição já foi anulada' using errcode = 'P0001';
  end if;

  perform public.community_rate_limit('contribution_void', 50, 3600);

  update public.community_contributions
     set status = 'voided', voided_by = auth.uid(), voided_at = now(), void_reason = v_reason
   where id = p_contribution_id;

  perform public.community_audit_write(
    'contribution_voided', 'success', v_row.user_id, 'contribution_void',
    p_contribution_id, v_row.country_id, v_row.city, v_row.event_id,
    jsonb_build_object('status', 'confirmed', 'amount', v_row.amount, 'currency', v_row.currency),
    jsonb_build_object('status', 'voided', 'reason', v_reason));

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.community_void_contribution(uuid, text) from public, anon;
grant execute on function public.community_void_contribution(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Reads — pending queue, ledger listing, per-event breakdown
-- ---------------------------------------------------------------------------

-- Requests awaiting a decision, with the amount the member pledged.
create or replace function public.community_pending_participations(
  p_country_id uuid default null,
  p_city text default null,
  p_event_id uuid default null,
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  registration_id uuid,
  event_id uuid,
  event_title text,
  event_city text,
  event_date date,
  user_id uuid,
  full_name text,
  username text,
  avatar_url text,
  declared_amount numeric,
  currency text,
  requested_at timestamptz,
  total_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.community_role();
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if v_role = 'organizer' then
    return query
    with base as (
      select ep.*, e.title, e.city as ecity, e.event_date, e.contribution_currency
        from public.event_participants ep
        join public.events e on e.id = ep.event_id
       where ep.status = 'pendente'
         and public.community_is_organizer_of(e.id)
         and (p_event_id is null or e.id = p_event_id)
    ), counted as (select count(*) as n from base)
    select b.id, b.event_id, b.title, b.ecity, b.event_date, b.user_id,
           p.full_name, p.username, p.avatar_url,
           b.contribution_declared, b.contribution_currency, b.registered_at, c.n
      from base b cross join counted c
      join public.profiles p on p.id = b.user_id
     order by b.registered_at
     limit v_limit offset v_offset;
    return;
  end if;

  select * into v_scope from public.community_resolve_scope('community.contributions.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  return query
  with base as (
    select ep.*, e.title, e.city as ecity, e.event_date, e.contribution_currency
      from public.event_participants ep
      join public.events e on e.id = ep.event_id
     where ep.status = 'pendente'
       and (v_country is null or e.country_id = v_country)
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key)
       and (p_event_id is null or e.id = p_event_id)
  ), counted as (select count(*) as n from base)
  select b.id, b.event_id, b.title, b.ecity, b.event_date, b.user_id,
         p.full_name, p.username, p.avatar_url,
         b.contribution_declared, b.contribution_currency, b.registered_at, c.n
    from base b cross join counted c
    join public.profiles p on p.id = b.user_id
   order by b.registered_at
   limit v_limit offset v_offset;
end;
$$;

revoke all on function public.community_pending_participations(uuid, text, uuid, integer, integer) from public, anon;
grant execute on function public.community_pending_participations(uuid, text, uuid, integer, integer) to authenticated;

-- The contributions ledger, scoped and paginated.
create or replace function public.community_contributions_list(
  p_country_id uuid default null,
  p_city text default null,
  p_event_id uuid default null,
  p_status text default 'confirmed',
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  contribution_id uuid,
  event_id uuid,
  event_title text,
  event_city text,
  event_date date,
  user_id uuid,
  full_name text,
  username text,
  avatar_url text,
  amount numeric,
  currency text,
  status text,
  confirmed_by_name text,
  confirmed_at timestamptz,
  voided_at timestamptz,
  void_reason text,
  note text,
  total_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.community_role();
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_status text := case when coalesce(p_status, 'confirmed') in ('confirmed', 'voided', 'all')
                        then coalesce(p_status, 'confirmed') else 'confirmed' end;
begin
  if v_role = 'organizer' then
    return query
    with base as (
      select cc.* from public.community_contributions cc
       where public.community_is_organizer_of(cc.event_id)
         and (p_event_id is null or cc.event_id = p_event_id)
         and (v_status = 'all' or cc.status = v_status)
    ), counted as (select count(*) as n from base)
    select b.id, b.event_id, e.title, e.city, e.event_date, b.user_id,
           p.full_name, p.username, p.avatar_url, b.amount, b.currency, b.status,
           cb.full_name, b.confirmed_at, b.voided_at, b.void_reason, b.note, c.n
      from base b cross join counted c
      join public.events e on e.id = b.event_id
      join public.profiles p on p.id = b.user_id
      left join public.profiles cb on cb.id = b.confirmed_by
     order by b.confirmed_at desc
     limit v_limit offset v_offset;
    return;
  end if;

  select * into v_scope from public.community_resolve_scope('community.contributions.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  return query
  with base as (
    select cc.* from public.community_contributions cc
     where (v_country is null or cc.country_id = v_country)
       and (v_city_key is null or cc.city_key = v_city_key)
       and (p_event_id is null or cc.event_id = p_event_id)
       and (v_status = 'all' or cc.status = v_status)
  ), counted as (select count(*) as n from base)
  select b.id, b.event_id, e.title, e.city, e.event_date, b.user_id,
         p.full_name, p.username, p.avatar_url, b.amount, b.currency, b.status,
         cb.full_name, b.confirmed_at, b.voided_at, b.void_reason, b.note, c.n
    from base b cross join counted c
    join public.events e on e.id = b.event_id
    join public.profiles p on p.id = b.user_id
    left join public.profiles cb on cb.id = b.confirmed_by
   order by b.confirmed_at desc
   limit v_limit offset v_offset;
end;
$$;

revoke all on function public.community_contributions_list(uuid, text, uuid, text, integer, integer) from public, anon;
grant execute on function public.community_contributions_list(uuid, text, uuid, text, integer, integer) to authenticated;

-- Per-event summary: who contributed, how much, and the event total. Totals are
-- grouped by currency so a figure is never a sum across different currencies.
create or replace function public.community_contribution_totals(
  p_country_id uuid default null,
  p_city text default null,
  p_event_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.community_role();
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_totals jsonb;
  v_contributors bigint;
  v_pending bigint;
begin
  if v_role = 'organizer' then
    select coalesce(jsonb_agg(x order by x->>'currency'), '[]'::jsonb) into v_totals from (
      select jsonb_build_object('currency', cc.currency, 'total', sum(cc.amount), 'count', count(*)) as x
        from public.community_contributions cc
       where cc.status = 'confirmed'
         and public.community_is_organizer_of(cc.event_id)
         and (p_event_id is null or cc.event_id = p_event_id)
       group by cc.currency
    ) s;

    select count(distinct cc.user_id) into v_contributors
      from public.community_contributions cc
     where cc.status = 'confirmed'
       and public.community_is_organizer_of(cc.event_id)
       and (p_event_id is null or cc.event_id = p_event_id);

    select count(*) into v_pending
      from public.event_participants ep
      join public.events e on e.id = ep.event_id
     where ep.status = 'pendente'
       and public.community_is_organizer_of(e.id)
       and (p_event_id is null or e.id = p_event_id);

    return jsonb_build_object(
      'totals', coalesce(v_totals, '[]'::jsonb),
      'contributors', coalesce(v_contributors, 0),
      'pending_requests', coalesce(v_pending, 0)
    );
  end if;

  select * into v_scope from public.community_resolve_scope('community.contributions.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  select coalesce(jsonb_agg(x order by x->>'currency'), '[]'::jsonb) into v_totals from (
    select jsonb_build_object('currency', cc.currency, 'total', sum(cc.amount), 'count', count(*)) as x
      from public.community_contributions cc
     where cc.status = 'confirmed'
       and (v_country is null or cc.country_id = v_country)
       and (v_city_key is null or cc.city_key = v_city_key)
       and (p_event_id is null or cc.event_id = p_event_id)
     group by cc.currency
  ) s;

  select count(distinct cc.user_id) into v_contributors
    from public.community_contributions cc
   where cc.status = 'confirmed'
     and (v_country is null or cc.country_id = v_country)
     and (v_city_key is null or cc.city_key = v_city_key)
     and (p_event_id is null or cc.event_id = p_event_id);

  select count(*) into v_pending
    from public.event_participants ep
    join public.events e on e.id = ep.event_id
   where ep.status = 'pendente'
     and (v_country is null or e.country_id = v_country)
     and (v_city_key is null or public.community_city_key(e.city) = v_city_key)
     and (p_event_id is null or e.id = p_event_id);

  return jsonb_build_object(
    'totals', coalesce(v_totals, '[]'::jsonb),
    'contributors', coalesce(v_contributors, 0),
    'pending_requests', coalesce(v_pending, 0)
  );
end;
$$;

revoke all on function public.community_contribution_totals(uuid, text, uuid) from public, anon;
grant execute on function public.community_contribution_totals(uuid, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 9. Wire the new store into context and overview
-- ---------------------------------------------------------------------------

create or replace function public.community_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text;
  v_country uuid;
  v_city text;
  v_perms text[];
  v_countries jsonb;
  v_events jsonb;
begin
  if auth.uid() is null then
    return jsonb_build_object('role', 'anonymous', 'permissions', '[]'::jsonb);
  end if;

  v_role := public.community_role();

  select array_agg(perm order by perm) into v_perms
  from unnest(array[
    'community.dashboard.read','community.members.read','community.members.manage',
    'community.team.read','community.organizers.assign','community.city_leaders.assign',
    'community.country_leaders.assign','community.events.read','community.attendance.read',
    'community.contributions.read','community.contributions.manage',
    'community.communications.send','community.incidents.read',
    'community.incidents.manage','community.reports.read','community.reports.create',
    'community.audit.read','community.admin.override'
  ]) as perm
  where public.community_role_grants(v_role, perm);

  if v_role = 'global_admin' then
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.name), '[]'::jsonb)
      into v_countries from public.countries c;
  elsif v_role in ('country_leader', 'city_leader') then
    v_country := public.community_scope_country();
    select p.leadership_city into v_city from public.profiles p where p.id = auth.uid();
    if v_role = 'country_leader' then v_city := null; end if;
    select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name)), '[]'::jsonb)
      into v_countries from public.countries c where c.id = v_country;
  else
    v_countries := '[]'::jsonb;
  end if;

  if v_role = 'organizer' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', e.id, 'title', e.title, 'city', e.city, 'country_id', e.country_id,
             'event_date', e.event_date) order by e.event_date desc), '[]'::jsonb)
      into v_events
      from public.events e
     where e.organizer_id = auth.uid()
        or exists (select 1 from public.community_role_assignments a
                    where a.user_id = auth.uid() and a.role = 'organizer'
                      and a.status = 'active' and a.event_id = e.id);
  else
    v_events := '[]'::jsonb;
  end if;

  return jsonb_build_object(
    'role', v_role,
    'permissions', to_jsonb(coalesce(v_perms, array[]::text[])),
    'country_id', v_country,
    'country_name', (select c.name from public.countries c where c.id = v_country),
    'city', v_city,
    'countries', coalesce(v_countries, '[]'::jsonb),
    'events', coalesce(v_events, '[]'::jsonb),
    -- Contributions now have a real store: public.community_contributions.
    'contributions_tracked', true
  );
end;
$$;

revoke all on function public.community_context() from public, anon;
grant execute on function public.community_context() to authenticated;

create or replace function public.community_overview(
  p_country_id uuid default null,
  p_city text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_members bigint;
  v_new_members bigint;
  v_suspended bigint;
  v_cities bigint;
  v_upcoming bigint;
  v_past bigint;
  v_confirmed bigint;
  v_attended bigint;
  v_leaders bigint;
  v_organizers bigint;
  v_contributions bigint;
  v_pending bigint;
  v_totals jsonb;
  -- A registration only counts as a participation once it has been accepted;
  -- pending requests and refusals are neither participations nor cancellations.
  v_counts constant text[] := array['inscrito', 'presente', 'nao_compareceu'];
begin
  select * into v_scope from public.community_resolve_scope('community.dashboard.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  if v_country is null then
    select count(*) into v_members from public.profiles;
    select count(*) into v_new_members from public.profiles
      where created_at >= date_trunc('month', now());
    select count(distinct public.community_city_key(e.city)) into v_cities from public.events e;
    select count(*) filter (where (e.event_date + coalesce(e.end_time, e.start_time)) >= now()),
           count(*) filter (where (e.event_date + coalesce(e.end_time, e.start_time)) <  now())
      into v_upcoming, v_past from public.events e;
    select count(*) filter (where ep.status = any(v_counts)),
           count(*) filter (where ep.status = 'presente'),
           count(*) filter (where ep.status = 'pendente')
      into v_confirmed, v_attended, v_pending from public.event_participants ep;
    select count(*) into v_leaders from public.profiles
      where platform_role in ('leader', 'coordinator');
    select count(distinct a.user_id) into v_organizers
      from public.community_role_assignments a where a.role = 'organizer' and a.status = 'active';
    select count(*) into v_suspended from public.community_member_status where status = 'suspended';
    select count(*) into v_contributions from public.community_contributions where status = 'confirmed';
    select coalesce(jsonb_agg(x order by x->>'currency'), '[]'::jsonb) into v_totals from (
      select jsonb_build_object('currency', cc.currency, 'total', sum(cc.amount), 'count', count(*)) as x
        from public.community_contributions cc where cc.status = 'confirmed' group by cc.currency
    ) s;
  else
    select count(*) into v_members from public.community_member_ids(v_country, v_city_key);

    select count(*) into v_new_members
      from public.community_member_ids(v_country, v_city_key) m
      join public.profiles p on p.id = m.user_id
     where p.created_at >= date_trunc('month', now());

    select count(*) into v_suspended
      from public.community_member_ids(v_country, v_city_key) m
      join public.community_member_status s on s.user_id = m.user_id
     where s.status = 'suspended';

    select count(distinct public.community_city_key(e.city)) into v_cities
      from public.events e
     where e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key);

    select count(*) filter (where (e.event_date + coalesce(e.end_time, e.start_time)) >= now()),
           count(*) filter (where (e.event_date + coalesce(e.end_time, e.start_time)) <  now())
      into v_upcoming, v_past
      from public.events e
     where e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key);

    select count(*) filter (where ep.status = any(v_counts)),
           count(*) filter (where ep.status = 'presente'),
           count(*) filter (where ep.status = 'pendente')
      into v_confirmed, v_attended, v_pending
      from public.event_participants ep
      join public.events e on e.id = ep.event_id
     where e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key);

    select count(*) into v_leaders
      from public.profiles p
     where p.leadership_country_id = v_country
       and p.platform_role in ('leader', 'coordinator')
       and (v_city_key is null
            or p.platform_role = 'leader'
            or public.community_city_key(p.leadership_city) = v_city_key);

    select count(distinct a.user_id) into v_organizers
      from public.community_role_assignments a
      join public.events e on e.id = a.event_id
     where a.role = 'organizer' and a.status = 'active'
       and e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key);

    select count(*) into v_contributions
      from public.community_contributions cc
     where cc.status = 'confirmed'
       and cc.country_id = v_country
       and (v_city_key is null or cc.city_key = v_city_key);

    select coalesce(jsonb_agg(x order by x->>'currency'), '[]'::jsonb) into v_totals from (
      select jsonb_build_object('currency', cc.currency, 'total', sum(cc.amount), 'count', count(*)) as x
        from public.community_contributions cc
       where cc.status = 'confirmed'
         and cc.country_id = v_country
         and (v_city_key is null or cc.city_key = v_city_key)
       group by cc.currency
    ) s;
  end if;

  return jsonb_build_object(
    'country_id', v_country,
    'city', v_scope.city,
    'total_members', coalesce(v_members, 0),
    'active_members', greatest(coalesce(v_members, 0) - coalesce(v_suspended, 0), 0),
    'suspended_members', coalesce(v_suspended, 0),
    'new_members_this_month', coalesce(v_new_members, 0),
    'cities', coalesce(v_cities, 0),
    'upcoming_events', coalesce(v_upcoming, 0),
    'past_events', coalesce(v_past, 0),
    'confirmed_participants', coalesce(v_confirmed, 0),
    'qr_attendances', coalesce(v_attended, 0),
    'attendance_rate', case when coalesce(v_confirmed, 0) = 0 then null
                            else round((v_attended::numeric / v_confirmed) * 100, 1) end,
    -- Count of confirmed contribution records. Money is in `contribution_totals`,
    -- split per currency — the two are never conflated into one number.
    'confirmed_contributions', coalesce(v_contributions, 0),
    'contribution_totals', coalesce(v_totals, '[]'::jsonb),
    'pending_requests', coalesce(v_pending, 0),
    'contributions_tracked', true,
    'community_leaders', coalesce(v_leaders, 0),
    'organizers', coalesce(v_organizers, 0)
  );
end;
$$;

revoke all on function public.community_overview(uuid, text) from public, anon;
grant execute on function public.community_overview(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Member detail — real contribution history for one member
-- ---------------------------------------------------------------------------

-- Same function as 20260821130000, with the two contribution fields now backed
-- by the ledger and a per-currency breakdown for this member. Everything else,
-- including the scope check that makes ?member=<someone-else> useless, is
-- unchanged.
create or replace function public.community_member_detail(
  p_user_id uuid,
  p_country_id uuid,
  p_city text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_scope record;
  v_country uuid;
  v_city_key text;
  v_profile record;
  v_stats record;
  v_history jsonb;
  v_recent jsonb;
  v_contributions bigint;
  v_totals jsonb;
  v_can_see_money boolean;
  v_counts constant text[] := array['inscrito', 'presente', 'nao_compareceu'];
begin
  if p_country_id is null or p_user_id is null then
    raise exception 'A country and a member are required' using errcode = '22023';
  end if;

  select * into v_scope from public.community_resolve_scope('community.members.read', p_country_id, p_city);
  v_country := v_scope.country_id;
  v_city_key := public.community_city_key(v_scope.city);

  perform public.community_rate_limit('members.detail', 120, 60);

  if not exists (select 1 from public.community_member_ids(v_country, v_city_key) m where m.user_id = p_user_id) then
    perform public.community_audit_write(
      'unauthorized_scope_attempt', 'denied', p_user_id, 'community_member', null, v_country, v_scope.city);
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  select p.id, p.full_name, p.username, p.avatar_url, p.country, p.current_city,
         p.created_at, p.community_visas, p.platform_role, p.leadership_city,
         p.leadership_country_id
    into v_profile
    from public.profiles p where p.id = p_user_id;

  select count(*) as events_joined,
         count(*) filter (where ep.status = any(v_counts)) as confirmed,
         count(*) filter (where ep.status = 'presente') as attended,
         count(*) filter (where ep.status = 'nao_compareceu') as no_shows,
         max(greatest(ep.registered_at, coalesce(ep.checkin_at, ep.registered_at))) as last_activity
    into v_stats
    from public.event_participants ep
    join public.events e on e.id = ep.event_id
   where ep.user_id = p_user_id
     and e.country_id = v_country
     and (v_city_key is null or public.community_city_key(e.city) = v_city_key);

  -- Reading what a member contributed is its own permission: members.read alone
  -- opens this page, but the money stays hidden without contributions.read.
  v_can_see_money := public.community_can('community.contributions.read', v_country, v_scope.city);

  if v_can_see_money then
    select count(*) into v_contributions
      from public.community_contributions cc
     where cc.user_id = p_user_id and cc.status = 'confirmed'
       and cc.country_id = v_country
       and (v_city_key is null or cc.city_key = v_city_key);

    select coalesce(jsonb_agg(x order by x->>'currency'), '[]'::jsonb) into v_totals from (
      select jsonb_build_object('currency', cc.currency, 'total', sum(cc.amount), 'count', count(*)) as x
        from public.community_contributions cc
       where cc.user_id = p_user_id and cc.status = 'confirmed'
         and cc.country_id = v_country
         and (v_city_key is null or cc.city_key = v_city_key)
       group by cc.currency
    ) s;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'role', a.role, 'city', a.city, 'event_id', a.event_id,
           'status', a.status, 'assigned_at', a.assigned_at, 'revoked_at', a.revoked_at
         ) order by a.assigned_at desc), '[]'::jsonb)
    into v_history
    from public.community_role_assignments a
   where a.user_id = p_user_id and a.country_id = v_country;

  select coalesce(jsonb_agg(x order by x->>'event_date' desc), '[]'::jsonb) into v_recent
  from (
    select jsonb_build_object(
             'event_id', e.id, 'title', e.title, 'city', e.city,
             'event_date', e.event_date, 'status', ep.status,
             'checkin_at', ep.checkin_at) as x
      from public.event_participants ep
      join public.events e on e.id = ep.event_id
     where ep.user_id = p_user_id
       and e.country_id = v_country
       and (v_city_key is null or public.community_city_key(e.city) = v_city_key)
     order by e.event_date desc
     limit 20
  ) t;

  return jsonb_build_object(
    'user_id', v_profile.id,
    'full_name', v_profile.full_name,
    'username', v_profile.username,
    'avatar_url', v_profile.avatar_url,
    'country', v_profile.country,
    'city', v_profile.current_city,
    'member_since', v_profile.created_at,
    'community_visas', v_profile.community_visas,
    'community_role', case
      when v_profile.platform_role = 'leader' and v_profile.leadership_country_id = v_country then 'country_leader'
      when v_profile.platform_role = 'coordinator' and v_profile.leadership_country_id = v_country then 'city_leader'
      else 'member' end,
    'leadership_city', v_profile.leadership_city,
    'events_joined', coalesce(v_stats.events_joined, 0),
    'confirmed_participations', coalesce(v_stats.confirmed, 0),
    'qr_attendances', coalesce(v_stats.attended, 0),
    'no_shows', coalesce(v_stats.no_shows, 0),
    'confirmed_contributions', case when v_can_see_money then coalesce(v_contributions, 0) end,
    'contribution_totals', case when v_can_see_money then coalesce(v_totals, '[]'::jsonb) end,
    'contributions_tracked', v_can_see_money,
    'last_community_activity', v_stats.last_activity,
    'community_status', coalesce(
      (select s.status from public.community_member_status s where s.user_id = p_user_id), 'active'),
    'community_status_reason',
      (select s.reason from public.community_member_status s where s.user_id = p_user_id),
    'role_history', v_history,
    'recent_events', v_recent
  );
end;
$$;

revoke all on function public.community_member_detail(uuid, uuid, text) from public, anon;
grant execute on function public.community_member_detail(uuid, uuid, text) to authenticated;
