-- Generalize the existing event contribution ledger to also carry Community
-- Help contributions, instead of building a second, disconnected ledger.
--
-- event_id becomes optional and help_request_id is added; exactly one of the
-- two must be set. This is deliberately a typed dual-FK rather than a single
-- generic (source_type, source_id uuid) pair: Postgres foreign keys give
-- referential integrity that a generic uuid column cannot, and a generated
-- source_type column below still gives the register the source_type/
-- source_id-SHAPED read the existing Contribution Register can group by.
--
-- The existing per-(event_id,user_id) uniqueness is untouched and safe:
-- Postgres never treats two NULLs as equal in a unique index, so help-request
-- rows (event_id always NULL) are simply outside that constraint's domain --
-- a donor can contribute to the same help request more than once, which the
-- one-pledge-per-event rule was never meant to prevent anyway.

alter table public.community_contributions
  alter column event_id drop not null;

alter table public.community_contributions
  add column if not exists help_request_id uuid references public.community_help_requests(id) on delete restrict,
  add column if not exists idempotency_key uuid,
  add column if not exists platform_fee_bps integer,
  add column if not exists platform_amount numeric(14,2),
  add column if not exists beneficiary_amount numeric(14,2),
  add column if not exists rejected_by uuid references public.profiles(id) on delete set null,
  add column if not exists rejected_at timestamptz,
  add column if not exists rejection_reason text;

-- This table is fully column-granted (every existing column has its own
-- per-column SELECT grant to `authenticated`, not a blanket table grant) --
-- ADD COLUMN does not extend that automatically, so a frontend `select('*')`
-- against this table would start failing the instant this migration lands
-- unless the new columns are granted in the SAME migration.
grant select (
  help_request_id, idempotency_key, platform_fee_bps, platform_amount,
  beneficiary_amount, rejected_by, rejected_at, rejection_reason
) on public.community_contributions to authenticated;

comment on column public.community_contributions.help_request_id is
  'Set for Community Help contributions; NULL for event contributions. Exactly one of event_id/help_request_id is set (community_contributions_source_check).';
comment on column public.community_contributions.platform_fee_bps is
  'Snapshot of the platform fee (basis points) that applied AT CONFIRMATION TIME. Never recomputed from the current global rate, so a later rate change cannot rewrite history.';

alter table public.community_contributions
  add constraint community_contributions_source_check
  check (
    (event_id is not null and help_request_id is null)
    or (event_id is null and help_request_id is not null)
  );

-- gross = platform + beneficiary, always, for every confirmed help contribution.
-- Event-sourced rows never populate the split (no platform cut on events today),
-- so the check only binds once a row is both help-sourced and confirmed.
alter table public.community_contributions
  add constraint community_contributions_split_check
  check (
    help_request_id is null
    or status <> 'confirmed'
    or (
      platform_fee_bps is not null
      and platform_amount is not null
      and beneficiary_amount is not null
      and platform_amount >= 0
      and beneficiary_amount >= 0
      and platform_amount + beneficiary_amount = amount
    )
  );

alter table public.community_contributions
  add column if not exists source_type text generated always as (
    case when event_id is not null then 'event' else 'community_help' end
  ) stored;

grant select (source_type) on public.community_contributions to authenticated;

create unique index if not exists uq_community_contribution_idempotency
  on public.community_contributions (idempotency_key) where idempotency_key is not null;

create index if not exists idx_community_contrib_help_request
  on public.community_contributions (help_request_id, status) where help_request_id is not null;

-- ---------------------------------------------------------------------------
-- status widens to support the pending/rejected states a Community Help
-- donation needs before a leader decides on it (events never insert a
-- pending community_contributions row -- their "pending" lives entirely in
-- event_participants.status='pendente' instead, so this is purely additive).
-- ---------------------------------------------------------------------------

alter table public.community_contributions drop constraint community_contributions_status_check;
alter table public.community_contributions add constraint community_contributions_status_check
  check (status in ('pending', 'confirmed', 'rejected', 'voided'));

alter table public.community_contributions drop constraint community_contributions_void_consistent;
alter table public.community_contributions add constraint community_contributions_void_consistent
  check (
    (status = 'confirmed' and voided_at is null and voided_by is null and void_reason is null)
    or (status = 'voided' and voided_at is not null)
    or (status = 'pending' and voided_at is null and voided_by is null and void_reason is null
        and rejected_at is null and rejected_by is null and rejection_reason is null)
    or (status = 'rejected' and rejected_at is not null)
  );

-- confirmed_at/confirmed_by were NOT NULL-by-default (confirmed_at defaulted
-- to now()) because every row used to be born already confirmed. A pending
-- help contribution is not confirmed yet, so both become nullable, set only
-- by community_help_confirm_contribution() on the pending -> confirmed move.
alter table public.community_contributions alter column confirmed_at drop not null;
alter table public.community_contributions alter column confirmed_at drop default;

-- ---------------------------------------------------------------------------
-- Extend the append-only guarantee to the new columns and new transitions.
-- ---------------------------------------------------------------------------

create or replace function public.community_contribution_immutable()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Contributions are append-only: delete is not allowed'
      using errcode = '42501';
  end if;

  if new.event_id is distinct from old.event_id
     or new.help_request_id is distinct from old.help_request_id
     or new.user_id is distinct from old.user_id
     or new.amount is distinct from old.amount
     or new.currency is distinct from old.currency
     or new.country_id is distinct from old.country_id
     or new.created_at is distinct from old.created_at then
    raise exception 'A contribution''s source, contributor, amount, currency and country are immutable'
      using errcode = '42501';
  end if;

  if old.status = 'pending' then
    if new.status not in ('pending', 'confirmed', 'rejected') then
      raise exception 'Invalid contribution state transition' using errcode = '42501';
    end if;
    return new;
  end if;

  if old.status = 'confirmed' then
    if new.status not in ('confirmed', 'voided') then
      raise exception 'Confirmed contributions are immutable: void instead of changing them'
        using errcode = '42501';
    end if;
    -- The financial split, once confirmed, is exactly as historically frozen
    -- as the amount itself -- a void does not touch it, only status/void_*.
    if new.platform_fee_bps is distinct from old.platform_fee_bps
       or new.platform_amount is distinct from old.platform_amount
       or new.beneficiary_amount is distinct from old.beneficiary_amount
       or new.confirmed_by is distinct from old.confirmed_by
       or new.confirmed_at is distinct from old.confirmed_at then
      raise exception 'A confirmed contribution''s financial split is immutable'
        using errcode = '42501';
    end if;
    return new;
  end if;

  raise exception 'A % contribution cannot be changed', old.status using errcode = '42501';
end;
$$;

-- ---------------------------------------------------------------------------
-- Two new permissions, deliberately separate from community.contributions.*
-- (which stays event-only) so a grant an org already made for event-money
-- oversight does not silently widen into Community Help oversight too.
-- Organizers never receive either: every Community Help RPC calls
-- community_can(permission, country_id, city, NULL) with a null event id,
-- and community_can's organizer branch requires a non-null event id --
-- organizers are refused automatically, with no extra code needed here.
-- ---------------------------------------------------------------------------

create or replace function public.community_role_grants(p_role text, p_permission text)
returns boolean
language sql
immutable parallel safe
set search_path to 'pg_catalog'
as $$
  select case p_role
    when 'global_admin' then p_permission in (
      'community.dashboard.read','community.members.read','community.members.manage',
      'community.team.read','community.organizers.assign','community.city_leaders.assign',
      'community.country_leaders.assign','community.events.read','community.attendance.read',
      'community.contributions.read','community.contributions.manage',
      'community.help.read','community.help.manage',
      'community.communications.send','community.incidents.read',
      'community.incidents.manage','community.reports.read','community.reports.create',
      'community.audit.read','community.admin.override'
    )
    when 'country_leader' then p_permission in (
      'community.dashboard.read','community.members.read','community.members.manage',
      'community.team.read','community.organizers.assign','community.city_leaders.assign',
      'community.events.read','community.attendance.read',
      'community.contributions.read','community.contributions.manage',
      'community.help.read','community.help.manage',
      'community.communications.send','community.incidents.read','community.incidents.manage',
      'community.reports.read','community.reports.create','community.audit.read'
    )
    when 'city_leader' then p_permission in (
      'community.dashboard.read','community.members.read','community.members.manage',
      'community.team.read','community.organizers.assign','community.events.read',
      'community.attendance.read','community.contributions.read','community.contributions.manage',
      'community.help.read','community.help.manage',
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
