-- Modo PANFILO.ai, phase 2: a member's request for proposals, the specialists' answers, the trail.
--
-- WHY. Panfilo.ai asks specialists, for a member, the price and length of a consultation for a case
-- only a person can handle: a service the platform does not list, the human review of a document, a
-- legal situation (the owner, 2026-10-25 and 2026-10-29: verified specialists only, no commission,
-- payment stays direct, no waiting). The member approves the exact text and the recipients on a card
-- before anything is sent; the specialist answers in the Professional Hub with a structured proposal,
-- declines with one tap, or reports the request; the member compares and, in 20261030101000, accepts.
-- The specialist never sees the member's name, photo or contacts before an acceptance: the request
-- carries a pseudonym (P- and six characters) and the text the member approved, nothing else.
--
-- WHAT.
--   - panfilo_requests: one request per card the member confirmed, with the consent the database
--     computes (a hash over the text, the recipients and the facts), a client key for replays, and
--     an expiry of 14 days. The text can only disappear, through redaction (30 days after closing,
--     or 90 days after the booked consultation ended; deleted outright at 180 days without a booking).
--   - panfilo_request_recipients: the specialists asked, each with a rank, the reasons the member
--     saw, a 48-hour deadline, the answer (seen, quoted, declined, ...) and one round of adjustment.
--   - panfilo_quotes: the frozen terms of a proposal (price, length, mode, up to 3 times from the
--     specialist's own agenda, validity, whether Panfilo.ai may book at once), version 1 and at most
--     one replacement. The booking a member accepts hangs on the quote: bookings is not altered.
--   - panfilo_case_events: the append-only trail for disputes, typed facts only, never text; without
--     foreign keys, as panfilo_mode_events (a cascade is a DELETE the append-only trigger refuses).
--   - panfilo_member_blocks: "no more requests from this member", written by a decline, read only by
--     the eligibility predicate; the member never learns of it. Removed by staff, by SQL.
--   - reports.panfilo_request_id: a report from a specialist goes into the staff's existing queue.
--   - Every table is closed to every client role; every read and write is a SECURITY DEFINER function
--     that resolves the caller itself (auth.uid(), hub_owned_business_id()): no id from a client or a
--     model decides who may do what. Missing and not yours answer the same 404.
--   - Nothing is e-mailed by this release: every new notification is in-app (email_status 'skip'),
--     because members cannot stop e-mails yet (the owner, 2026-10-25). Accepting a quote creates an
--     ordinary booking, whose own notifications e-mail as they always did (20261030101000).
--
-- LOCK ORDER, obeyed by every function here and in 20261030101000 (a different order would deadlock):
--   1. the request row (panfilo_requests ... for update)
--   2. the recipient row (panfilo_request_recipients ... for update)
--   3. pg_advisory_xact_lock(hashtextextended('panfilo:' || business, 0))   — the inbound caps
--   4. pg_advisory_xact_lock(hashtextextended('booking:' || business, 0))   — the agenda, as booking_create
--   panfilo_request_create (new rows, nothing to lock) takes 'panfilo-member:' || member before counting
--   the member's caps, then the 'panfilo:' locks in sorted order. panfilo_housekeeping never waits:
--   every pick is FOR UPDATE SKIP LOCKED, requests before recipients.
--
-- ROLLBACK (as postgres, in one transaction):
--   drop function if exists public.panfilo_housekeeping(), public.panfilo_request_report(uuid, text),
--     public.panfilo_recipients_decline_open(), public.panfilo_recipient_decline(uuid, text, boolean),
--     public.panfilo_quote_send(uuid, jsonb), public.panfilo_slots(integer, timestamptz, timestamptz),
--     public.panfilo_request_open(uuid), public.panfilo_inbox(text, integer, text),
--     public.panfilo_requests_erase_mine(), public.panfilo_requests_export_mine(),
--     public.panfilo_request_withdraw(uuid), public.panfilo_requests_mine(uuid, integer),
--     public.panfilo_request_create(jsonb), public.panfilo_case_candidates(uuid[], text),
--     public.panfilo_mode_open_queue(timestamptz), public.panfilo_notifications_write(text[], uuid[], uuid[]),
--     public.panfilo_request_close(uuid, text, text, uuid), public.panfilo_inbox_item(uuid, boolean),
--     public.panfilo_requests_of(uuid, uuid, integer, boolean),
--     public.panfilo_slot_candidates(uuid, integer, timestamptz, timestamptz, timestamptz),
--     public.panfilo_specialist_eligible(uuid, uuid, text), public.panfilo_page_answers(uuid),
--     public.panfilo_text_ok(text, integer, integer);
--   drop table if exists public.panfilo_case_events, public.panfilo_quotes, public.panfilo_request_recipients,
--     public.panfilo_member_blocks, public.panfilo_requests;   -- the triggers go with the tables
--   drop function if exists public.panfilo_requests_enforce_transition(), public.panfilo_recipients_enforce_transition(),
--     public.panfilo_quotes_enforce_transition();
--   alter table public.reports drop column if exists panfilo_request_id;   -- the index and the foreign key go with it
--   delete from public.notifications where type like 'panfilo\_%' and type <> 'panfilo_mode_intro';
--   delete from supabase_migrations.schema_migrations where version = '20261030100000';

set local lock_timeout = '5s';

-- ── 1. The member's request ────────────────────────────────────────────────────────────────────
create table if not exists public.panfilo_requests (
  id uuid primary key default gen_random_uuid(),
  -- The pseudonym a specialist sees.
  ref text not null unique check (ref ~ '^P-[A-Z0-9]{6}$'),
  member_id uuid not null references public.profiles(id) on delete cascade,
  case_type text not null check (case_type in ('no_listed_service', 'document_review', 'legal_review')),
  help_kind text not null check (help_kind in ('lawyer', 'translator', 'consultant', 'agency', 'language', 'visa', 'banking')),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  language text not null check (language in ('pt', 'en', 'fr', 'es')),
  title text check (title is null or char_length(title) between 3 and 80),
  brief text check (brief is null or char_length(brief) between 20 and 1200),
  redacted_at timestamptz,
  mode_wanted text not null check (mode_wanted in ('standard', 'video', 'any')),
  time_window text not null check (time_window in ('this_week', 'two_weeks', 'month', 'flexible')),
  strategy text not null check (strategy in ('single', 'compare')),
  sensitive boolean not null default false,
  status text not null default 'open' check (status in ('open', 'booked', 'closed', 'withdrawn', 'expired')),
  -- What the member confirmed, hashed by the database: the card version, the language, the time.
  consent jsonb not null check (jsonb_typeof(consent) = 'object' and octet_length(consent::text) <= 2048),
  client_key text not null check (client_key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  closed_at timestamptz,
  -- The text goes only through redaction, title and brief together.
  constraint panfilo_requests_redaction check ((redacted_at is null) = (brief is not null) and (redacted_at is null) = (title is not null))
);
create index if not exists panfilo_requests_member_idx on public.panfilo_requests (member_id, created_at desc);
create index if not exists panfilo_requests_open_idx on public.panfilo_requests (expires_at) where status = 'open';
-- A replayed card finds its request only while that request is open: withdrawn and asked again, the
-- same arguments make a new request (and reach the specialists again).
create unique index if not exists panfilo_requests_replay_uidx on public.panfilo_requests (member_id, client_key) where status = 'open';
alter table public.panfilo_requests enable row level security;
revoke all on public.panfilo_requests from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.panfilo_requests to service_role;

-- ── 2. The specialists asked ───────────────────────────────────────────────────────────────────
create table if not exists public.panfilo_request_recipients (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.panfilo_requests(id) on delete cascade,
  business_id uuid not null references public.business_profiles(id) on delete cascade,
  -- Copied from the request (the pair's open index and the caps read it); no foreign key, the request cascades.
  member_id uuid not null,
  owner_id uuid,
  rank smallint not null check (rank between 1 and 3),
  reasons text[] not null default '{}' check (cardinality(reasons) <= 6 and reasons <@ array['exact_kind', 'verified', 'rating', 'country', 'language']::text[]),
  status text not null default 'sent'
    check (status in ('sent', 'seen', 'quoted', 'adjustment_requested', 'declined', 'expired', 'withdrawn', 'accepted', 'not_chosen')),
  seen_at timestamptz,
  answered_at timestamptz,
  closed_at timestamptz,
  answer_due_at timestamptz not null,
  decline_reason text check (decline_reason in ('not_my_area', 'no_availability', 'need_more_info', 'inappropriate', 'other', 'mode_off')),
  adj_target_price numeric check (adj_target_price is null or (adj_target_price >= 0 and adj_target_price < 1e10 and adj_target_price = round(adj_target_price, 2))),
  adj_target_minutes smallint check (adj_target_minutes is null or adj_target_minutes in (15, 30, 45, 60, 75, 90, 120, 150, 180, 240)),
  adj_other_times boolean,
  adj_requested_at timestamptz,
  adj_answer text check (adj_answer in ('revised', 'kept', 'expired')),
  created_at timestamptz not null default now(),
  constraint panfilo_recipients_pair unique (request_id, business_id),
  constraint panfilo_recipients_adj_shape check ((adj_requested_at is null) = (adj_target_price is null and adj_target_minutes is null and adj_other_times is null)),
  constraint panfilo_recipients_adj_answer check (adj_answer is null or adj_requested_at is not null)
);
-- One open request between a member and a specialist at a time.
create unique index if not exists panfilo_recipients_open_pair_uidx on public.panfilo_request_recipients (member_id, business_id)
  where status in ('sent', 'seen', 'quoted', 'adjustment_requested');
create index if not exists panfilo_recipients_inbox_idx on public.panfilo_request_recipients (business_id, status, created_at desc);
create index if not exists panfilo_recipients_due_idx on public.panfilo_request_recipients (answer_due_at)
  where status in ('sent', 'seen', 'adjustment_requested');
create index if not exists panfilo_recipients_request_idx on public.panfilo_request_recipients (request_id);
alter table public.panfilo_request_recipients enable row level security;
revoke all on public.panfilo_request_recipients from public, anon, authenticated, service_role;
grant select, insert, update on public.panfilo_request_recipients to service_role;

-- ── 3. The proposals ───────────────────────────────────────────────────────────────────────────
create table if not exists public.panfilo_quotes (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.panfilo_request_recipients(id) on delete cascade,
  business_id uuid not null,
  version smallint not null check (version between 1 and 2),
  price numeric not null check (price >= 0 and price < 1e10 and price = round(price, 2)),
  currency text references public.financial_currencies(code),
  price_includes_taxes boolean not null,
  duration_minutes smallint not null check (duration_minutes in (15, 30, 45, 60, 75, 90, 120, 150, 180, 240)),
  mode text not null check (mode in ('standard', 'video')),
  panfilo_may_book boolean not null,
  proposed_times timestamptz[] not null check (cardinality(proposed_times) between 1 and 3),
  -- The specialist's zone when the proposal was made.
  time_zone text not null,
  turnaround_value smallint check (turnaround_value is null or turnaround_value between 1 and 365),
  turnaround_unit text check (turnaround_unit in ('days', 'weeks', 'months')),
  note text check (note is null or char_length(note) <= 300),
  -- The validity the specialist chose: what "the same terms" compares and what a revision starts from.
  -- valid_until is the instant it gave when sent, capped by the first time minus the page's notice.
  validity_hours smallint not null check (validity_hours in (24, 72, 168)),
  valid_until timestamptz not null,
  status text not null default 'active' check (status in ('active', 'superseded', 'accepted', 'expired', 'withdrawn', 'not_chosen')),
  -- The booking the member accepted this proposal into. The link lives here: bookings is not altered.
  -- No foreign key: an account's deletion would reach this row twice, through its request (deleted)
  -- and through its booking (set to null), and the second path re-checks a row the first removes.
  -- A booking only disappears with its member or its page, which take the proposal along; retention
  -- joins bookings itself.
  booking_id uuid,
  created_at timestamptz not null default now(),
  constraint panfilo_quotes_version unique (recipient_id, version),
  constraint panfilo_quotes_price_currency check ((price = 0) = (currency is null)),
  constraint panfilo_quotes_turnaround_pair check ((turnaround_value is null) = (turnaround_unit is null))
);
create unique index if not exists panfilo_quotes_booking_uidx on public.panfilo_quotes (booking_id) where booking_id is not null;
create index if not exists panfilo_quotes_valid_idx on public.panfilo_quotes (valid_until) where status = 'active';
alter table public.panfilo_quotes enable row level security;
revoke all on public.panfilo_quotes from public, anon, authenticated, service_role;
grant select, insert, update on public.panfilo_quotes to service_role;

-- ── 4. The trail ───────────────────────────────────────────────────────────────────────────────
-- No foreign keys: the request may be deleted (retention, erasure) and the trail is the proof that
-- stays; a cascade would be a DELETE the append-only trigger refuses.
create table if not exists public.panfilo_case_events (
  id bigint generated always as identity primary key,
  request_id uuid not null,
  recipient_id uuid,
  quote_id uuid,
  actor_kind text not null check (actor_kind in ('member', 'specialist', 'system', 'staff')),
  actor_id uuid,
  event text not null check (event in ('created', 'seen', 'quoted', 'revised', 'adjust_asked', 'adjust_kept', 'declined', 'accepted',
                                       'booking_created', 'withdrawn', 'expired', 'not_chosen', 'reported', 'redacted', 'erased')),
  -- Typed values only (a rank, a price, a flag), never a title, a brief or a note.
  facts jsonb check (facts is null or (jsonb_typeof(facts) = 'object' and octet_length(facts::text) <= 1024)),
  created_at timestamptz not null default now()
);
create index if not exists panfilo_case_events_request_idx on public.panfilo_case_events (request_id, created_at);
alter table public.panfilo_case_events enable row level security;
revoke all on public.panfilo_case_events from public, anon, authenticated, service_role;
grant select, insert on public.panfilo_case_events to service_role;
drop trigger if exists panfilo_case_events_append_only on public.panfilo_case_events;
create trigger panfilo_case_events_append_only
  before update or delete on public.panfilo_case_events
  for each row execute function public.fin_block_mutation();
drop trigger if exists panfilo_case_events_no_truncate on public.panfilo_case_events;
create trigger panfilo_case_events_no_truncate
  before truncate on public.panfilo_case_events
  for each statement execute function public.fin_block_mutation();

-- ── 5. "No more requests from this member" ─────────────────────────────────────────────────────
create table if not exists public.panfilo_member_blocks (
  business_id uuid not null references public.business_profiles(id) on delete cascade,
  member_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (business_id, member_id)
);
alter table public.panfilo_member_blocks enable row level security;
revoke all on public.panfilo_member_blocks from public, anon, authenticated, service_role;
grant select, insert on public.panfilo_member_blocks to service_role;

-- ── 6. A report from a specialist goes into the staff's queue ──────────────────────────────────
alter table public.reports add column if not exists panfilo_request_id uuid;
do $block$
begin
  if not exists (select 1 from pg_constraint where conname = 'reports_panfilo_request_id_fkey') then
    alter table public.reports
      add constraint reports_panfilo_request_id_fkey
      foreign key (panfilo_request_id) references public.panfilo_requests(id) on delete set null;
  end if;
end;
$block$;
-- One report per specialist per request: a repeat is a no-op, not queue spam.
create unique index if not exists reports_reporter_panfilo_uidx
  on public.reports (reporter_id, panfilo_request_id)
  where panfilo_request_id is not null;

-- ── 7. The state machines, for every writer, SECURITY DEFINER callers included ─────────────────
-- A request: the member, the case, the consent never change; the status leaves 'open' once, for
-- good; the closing time is written by the closing itself; the text goes only through redaction.
create or replace function public.panfilo_requests_enforce_transition()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if (new.id, new.ref, new.member_id, new.case_type, new.help_kind, new.country_code, new.language, new.mode_wanted,
      new.time_window, new.strategy, new.sensitive, new.consent, new.client_key, new.created_at, new.expires_at)
     is distinct from
     (old.id, old.ref, old.member_id, old.case_type, old.help_kind, old.country_code, old.language, old.mode_wanted,
      old.time_window, old.strategy, old.sensitive, old.consent, old.client_key, old.created_at, old.expires_at) then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'A request''s member, case and consent never change.');
  end if;
  if new.status is distinct from old.status
     and (old.status = 'open' and new.status in ('booked', 'closed', 'withdrawn', 'expired')) is distinct from true then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'That status change is not allowed.');
  end if;
  if new.closed_at is distinct from old.closed_at
     and (new.status is distinct from old.status and new.closed_at is not null) is distinct from true then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'The closing time is written only by the closing itself.');
  end if;
  if (new.title, new.brief, new.redacted_at) is distinct from (old.title, old.brief, old.redacted_at)
     and (old.redacted_at is null and new.redacted_at is not null and new.title is null and new.brief is null) is distinct from true then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'The text goes only through redaction, once.');
  end if;
  return new;
end;
$$;
revoke all on function public.panfilo_requests_enforce_transition() from public, anon, authenticated;
grant execute on function public.panfilo_requests_enforce_transition() to service_role;
drop trigger if exists panfilo_requests_enforce_transition on public.panfilo_requests;
create trigger panfilo_requests_enforce_transition
  before update on public.panfilo_requests
  for each row execute function public.panfilo_requests_enforce_transition();

-- A recipient: the parties never change; the status follows a closed matrix and a terminal one never
-- moves; the adjustment is written once, answered once; the reason comes with the decline, the new
-- deadline with the adjustment, the closing time with the end.
create or replace function public.panfilo_recipients_enforce_transition()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if (new.id, new.request_id, new.business_id, new.member_id, new.owner_id, new.rank, new.reasons, new.created_at)
     is distinct from
     (old.id, old.request_id, old.business_id, old.member_id, old.owner_id, old.rank, old.reasons, old.created_at) then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'A recipient''s parties never change.');
  end if;
  if new.status is distinct from old.status
     and ((old.status = 'sent' and new.status in ('seen', 'quoted', 'declined', 'expired', 'withdrawn', 'not_chosen'))
          or (old.status = 'seen' and new.status in ('quoted', 'declined', 'expired', 'withdrawn', 'not_chosen'))
          or (old.status = 'quoted' and new.status in ('adjustment_requested', 'accepted', 'declined', 'expired', 'withdrawn', 'not_chosen'))
          or (old.status = 'adjustment_requested' and new.status in ('quoted', 'declined', 'accepted', 'expired', 'withdrawn', 'not_chosen')))
         is distinct from true then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'That status change is not allowed.');
  end if;
  if (new.adj_target_price, new.adj_target_minutes, new.adj_other_times, new.adj_requested_at)
     is distinct from (old.adj_target_price, old.adj_target_minutes, old.adj_other_times, old.adj_requested_at)
     and (old.adj_requested_at is null and new.adj_requested_at is not null) is distinct from true then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'An adjustment is asked once.');
  end if;
  if new.adj_answer is distinct from old.adj_answer
     and (old.adj_answer is null and new.adj_answer is not null) is distinct from true then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'An adjustment is answered once.');
  end if;
  if new.decline_reason is distinct from old.decline_reason
     and (new.status = 'declined' and old.status <> 'declined') is distinct from true then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'A reason is recorded only by the decline itself.');
  end if;
  if new.answer_due_at is distinct from old.answer_due_at
     and (new.status = 'adjustment_requested' and old.status <> 'adjustment_requested') is distinct from true then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'The deadline moves only with an adjustment.');
  end if;
  if new.seen_at is distinct from old.seen_at and (old.seen_at is null and new.seen_at is not null) is distinct from true then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'A request is seen once.');
  end if;
  if new.closed_at is distinct from old.closed_at
     and (old.closed_at is null and new.closed_at is not null
          and new.status in ('declined', 'expired', 'withdrawn', 'accepted', 'not_chosen')) is distinct from true then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'The closing time is written only by the end itself.');
  end if;
  return new;
end;
$$;
revoke all on function public.panfilo_recipients_enforce_transition() from public, anon, authenticated;
grant execute on function public.panfilo_recipients_enforce_transition() to service_role;
drop trigger if exists panfilo_recipients_enforce_transition on public.panfilo_request_recipients;
create trigger panfilo_recipients_enforce_transition
  before update on public.panfilo_request_recipients
  for each row execute function public.panfilo_recipients_enforce_transition();

-- A proposal: every term is frozen; the status leaves 'active' once; the booking is tied by the
-- acceptance alone, for good.
create or replace function public.panfilo_quotes_enforce_transition()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if (new.id, new.recipient_id, new.business_id, new.version, new.price, new.currency, new.price_includes_taxes, new.duration_minutes,
      new.mode, new.panfilo_may_book, new.proposed_times, new.time_zone, new.turnaround_value, new.turnaround_unit, new.note,
      new.validity_hours, new.valid_until, new.created_at)
     is distinct from
     (old.id, old.recipient_id, old.business_id, old.version, old.price, old.currency, old.price_includes_taxes, old.duration_minutes,
      old.mode, old.panfilo_may_book, old.proposed_times, old.time_zone, old.turnaround_value, old.turnaround_unit, old.note,
      old.validity_hours, old.valid_until, old.created_at) then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'A proposal''s terms never change.');
  end if;
  if new.status is distinct from old.status
     and (old.status = 'active' and new.status in ('superseded', 'accepted', 'expired', 'withdrawn', 'not_chosen')) is distinct from true then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'That status change is not allowed.');
  end if;
  if new.booking_id is distinct from old.booking_id
     and not (old.booking_id is null and new.booking_id is not null and old.status = 'active' and new.status = 'accepted') then
    perform public.booking_refuse(409, 'panfilo_state_invalid', 'A proposal is tied to a booking only by its acceptance.');
  end if;
  return new;
end;
$$;
revoke all on function public.panfilo_quotes_enforce_transition() from public, anon, authenticated;
grant execute on function public.panfilo_quotes_enforce_transition() to service_role;
drop trigger if exists panfilo_quotes_enforce_transition on public.panfilo_quotes;
create trigger panfilo_quotes_enforce_transition
  before update on public.panfilo_quotes
  for each row execute function public.panfilo_quotes_enforce_transition();

-- ── 8. Helpers (the server's, never a client's) ────────────────────────────────────────────────

-- A text a member or a specialist may send the other: clean, within its bounds, and carrying no way
-- to meet off the platform before an acceptance — no web address, no e-mail, no run of digits long
-- enough to be a phone number (nine, with spaces, dots, dashes or brackets between them), no
-- IBAN-shaped token (two letters, two digits, eleven to thirty more, at least ten of them digits).
-- containsContactDetails (src/lib/textSecurity.ts) is this rule's mirror on the device.
create or replace function public.panfilo_text_ok(p text, p_min integer, p_max integer)
returns boolean
language sql
immutable
security definer
set search_path = pg_catalog, public
as $$
  select p is not null
     and public.text_is_clean(p)
     and char_length(p) between p_min and p_max
     and p !~* '(https?://|www\.)'
     and p !~* '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}'
     and not exists (select 1 from regexp_matches(p, '\+?[0-9][0-9 ().\-]{7,}[0-9]', 'g') as m
                      where length(regexp_replace(m[1], '[^0-9]', '', 'g')) >= 9)
     and not exists (select 1 from regexp_matches(upper(replace(p, ' ', '')), '[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}', 'g') as m
                      where length(regexp_replace(m[1], '[^0-9]', '', 'g')) >= 10)
$$;
revoke all on function public.panfilo_text_ok(text, integer, integer) from public, anon, authenticated;
grant execute on function public.panfilo_text_ok(text, integer, integer) to service_role;

-- Whether a page may still answer a request it received: verified, and taking bookings (listed,
-- with an owner who is not blocked, a zone and a schedule). The eligibility to RECEIVE one is the
-- wider predicate below; a page that lost this answers nothing more and housekeeping closes what
-- it holds.
create or replace function public.panfilo_page_answers(p_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(bp.is_verified, false) and public.booking_business_state(p_business_id) is null
    from (select 1) as one
    left join public.business_profiles bp on bp.id = p_business_id;
$$;
revoke all on function public.panfilo_page_answers(uuid) from public, anon, authenticated;
grant execute on function public.panfilo_page_answers(uuid) to service_role;

-- The one predicate behind every candidate list and every send: may THIS page receive a request
-- from THIS member for THIS kind of case, now. Null when the page does not exist: not eligible.
-- The opening (switch and pilot), the page verified, not the member's own, taking bookings, the owner
-- not blocked and not blocked either way with the member, the mode on and accepting this format and
-- not paused, room left this rolling week and under ten unanswered requests, no decline of this member
-- in the last seven days, no open request between the two. The member's own compliance gate is not
-- here (it is bound to the caller): panfilo_request_create applies it itself.
create or replace function public.panfilo_specialist_eligible(p_business_id uuid, p_member_id uuid, p_case_type text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.panfilo_negotiation_open(p_business_id)
     and coalesce(bp.is_verified, false)
     and bp.owner_id is not null and bp.owner_id <> p_member_id
     and public.booking_business_state(p_business_id) is null
     and not public.business_account_blocked(bp.owner_id)
     and not public.users_are_blocked(bp.owner_id, p_member_id)
     and not exists (select 1 from public.panfilo_member_blocks x where x.business_id = p_business_id and x.member_id = p_member_id)
     and coalesce(m.enabled, true)
     and case when p_case_type = 'document_review' then coalesce(m.accepts_document_reviews, true) else coalesce(m.accepts_consultations, true) end
     and (m.paused_through is null or m.paused_through < (now() at time zone coalesce(bp.timezone, 'UTC'))::date)
     and (select count(*) from public.panfilo_request_recipients r
           where r.business_id = p_business_id and r.created_at > now() - interval '7 days') < coalesce(m.weekly_capacity, 5)
     and (select count(*) from public.panfilo_request_recipients r
           where r.business_id = p_business_id and r.status in ('sent', 'seen', 'adjustment_requested')) < 10
     and not exists (select 1 from public.panfilo_request_recipients r
                      where r.business_id = p_business_id and r.member_id = p_member_id
                        and r.status = 'declined' and r.answered_at > now() - interval '7 days')
     and not exists (select 1 from public.panfilo_request_recipients r
                      where r.business_id = p_business_id and r.member_id = p_member_id
                        and r.status in ('sent', 'seen', 'quoted', 'adjustment_requested'))
    from public.business_profiles bp
    left join public.panfilo_mode_settings m on m.business_id = bp.id
   where bp.id = p_business_id;
$$;
revoke all on function public.panfilo_specialist_eligible(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.panfilo_specialist_eligible(uuid, uuid, text) to service_role;

-- The specialist's free times for a session of p_minutes, by business: the rules of
-- booking_slot_candidates (weekly rules, step, notice, horizon, time off, the daylight-saving round
-- trip, the held slots with the buffer) without a service, because a proposal names its own length.
-- booking_slot_candidates is untouched; the suite proves the two agree. At most 14 days per call.
create or replace function public.panfilo_slot_candidates(p_business_id uuid, p_minutes integer, p_from timestamptz, p_to timestamptz, p_now timestamptz default now())
returns table (starts_at timestamptz)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_zone text;
  v_settings public.booking_settings;
  v_from timestamptz;
  v_to timestamptz;
  v_first date;
begin
  if p_from is null or p_to is null or p_to <= p_from or p_to - p_from > interval '14 days' then
    perform public.booking_refuse(422, 'panfilo_slots_range_invalid', 'A slot window is a non-empty range of at most 14 days.');
  end if;
  if p_minutes is null or p_minutes not in (15, 30, 45, 60, 75, 90, 120, 150, 180, 240) then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Choose a session length.', 'duration_minutes');
  end if;

  select bp.timezone into v_zone
    from public.business_profiles bp
   where bp.id = p_business_id
     and public.booking_business_state(p_business_id) is null;
  if v_zone is null then
    return;
  end if;

  v_settings := public.booking_settings_of(p_business_id);
  v_from := greatest(p_from, p_now + make_interval(mins => v_settings.min_notice_minutes));
  v_to := least(p_to, p_now + make_interval(days => v_settings.max_advance_days));
  if v_to <= v_from then
    return;
  end if;
  v_first := (v_from at time zone v_zone)::date;

  return query
    with days as (
      select v_first + i as local_date
        from generate_series(0, (v_to at time zone v_zone)::date - v_first) as i
    ),
    open_days as (
      select d.local_date, extract(isodow from d.local_date)::smallint as weekday
        from days d
       where not exists (select 1 from public.availability_time_off t
                          where t.business_id = p_business_id and d.local_date between t.starts_on and t.ends_on)
    ),
    candidates as (
      select (od.local_date + make_interval(mins => m)) as local_start,
             (od.local_date + make_interval(mins => m)) at time zone v_zone as slot_at
        from open_days od
        join public.availability_rules r on r.business_id = p_business_id and r.weekday = od.weekday
        cross join lateral generate_series(r.start_minute::integer, r.end_minute - p_minutes, v_settings.slot_step_minutes) as m
    )
    select c.slot_at
      from candidates c
     where c.slot_at >= v_from
       and c.slot_at < v_to
       and c.slot_at at time zone v_zone = c.local_start
       and not exists (
         select 1 from public.bookings b
          where b.business_id = p_business_id
            and b.status in ('pending', 'approved')
            and tstzrange(b.starts_at, b.busy_until, '[)')
                && tstzrange(c.slot_at, c.slot_at + make_interval(mins => p_minutes + v_settings.buffer_minutes), '[)'))
     order by c.slot_at;
end;
$$;
revoke all on function public.panfilo_slot_candidates(uuid, integer, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.panfilo_slot_candidates(uuid, integer, timestamptz, timestamptz, timestamptz) to service_role;

-- The notifications of one step, written by one INSERT ... SELECT (the badge's statement triggers
-- announce once per statement). The three arrays are aligned; a member-level kind has no recipient.
-- In the app only: every row is email_status 'skip'. The texts carry structured facts (the
-- pseudonym, a deadline, a price, a length, the specialist's public name) and never the title, the
-- brief or a note. Answers how many rows were new (the dedupe key makes every kind once per subject).
create or replace function public.panfilo_notifications_write(p_kinds text[], p_request_ids uuid[], p_recipient_ids uuid[])
returns integer
language sql
volatile
security definer
set search_path = pg_catalog, public
as $$
  with ins as (
    insert into public.notifications (user_id, business_id, type, title, content, status, email_status, link_path, scheduled_for, is_read, dedupe_key)
    select k.user_id, k.business_id, e.kind, t.title, t.content,
           'pending', 'skip',
           k.link_path, now(), false,
           'panfilo:' || coalesce(e.recipient_id::text, e.request_id::text) || ':' || e.kind
             || case when e.kind in ('panfilo_quote', 'panfilo_quote_revised') then ':v' || q.version else '' end
      from unnest(p_kinds, p_request_ids, p_recipient_ids) as e(kind, request_id, recipient_id)
      join public.panfilo_requests req on req.id = e.request_id
      left join public.panfilo_request_recipients r on r.id = e.recipient_id
      left join public.business_profiles bp on bp.id = r.business_id
      left join lateral (select x.version, x.price, x.currency, x.duration_minutes, x.valid_until
                           from public.panfilo_quotes x where x.recipient_id = r.id order by x.version desc limit 1) q on true
      left join public.financial_currencies c on c.code = q.currency
      cross join lateral (
        select e.kind in ('panfilo_request', 'panfilo_request_reminder', 'panfilo_request_closed', 'panfilo_adjustment_asked') as to_owner
      ) o
      cross join lateral (
        select case when o.to_owner then bp.owner_id else req.member_id end as user_id,
               case when o.to_owner then r.business_id end as business_id,
               case when o.to_owner
                    then '/dashboard?section=panfilo&view=' || case when e.kind = 'panfilo_request_closed' then 'archive' else 'new' end
                    else '/my-journey?tab=overview&pedido=' || req.id::text
               end as link_path
      ) k
      join public.profiles pr on pr.id = k.user_id
      cross join lateral (
        select lower(left(coalesce(nullif(btrim(pr.preferred_language), ''), nullif(btrim(pr.language), ''), 'pt'), 2)) as code
      ) lc
      cross join lateral (
        select case when lc.code in ('en', 'pt', 'fr', 'es') then lc.code else 'pt' end as lang
      ) l
      cross join lateral (
        select coalesce(nullif(bp.business_name, ''), nullif(bp.name, ''),
                        case l.lang when 'en' then 'the specialist' when 'fr' then 'le spécialiste' when 'es' then 'el especialista' else 'o especialista' end) as who,
               to_char(r.answer_due_at at time zone coalesce(bp.timezone, 'UTC'), 'DD/MM HH24:MI') || ' (' || coalesce(bp.timezone, 'UTC') || ')' as due,
               to_char(q.valid_until at time zone coalesce(bp.timezone, 'UTC'), 'DD/MM HH24:MI') || ' (' || coalesce(bp.timezone, 'UTC') || ')' as valid,
               case when q.price = 0 then case l.lang when 'en' then 'Free' when 'fr' then 'Gratuit' when 'es' then 'Gratis' else 'Gratuito' end
                    else to_char(q.price, 'FM999999999999990' || case when c.minor_units > 0 then '.' || repeat('0', c.minor_units) else '' end) || ' ' || q.currency
               end as price,
               q.duration_minutes::text || ' min' as length
      ) f
      cross join lateral (
        select case e.kind
                 when 'panfilo_request' then case l.lang
                   when 'en' then 'New request via Panfilo.ai · ' || req.ref
                   when 'fr' then 'Nouvelle demande via Panfilo.ai · ' || req.ref
                   when 'es' then 'Nueva solicitud vía Panfilo.ai · ' || req.ref
                   else 'Novo pedido via Panfilo.ai · ' || req.ref end
                 when 'panfilo_request_reminder' then case l.lang
                   when 'en' then 'Request ' || req.ref || ': 12 hours left to reply'
                   when 'fr' then 'Demande ' || req.ref || ' : il reste 12 heures pour répondre'
                   when 'es' then 'Solicitud ' || req.ref || ': quedan 12 horas para responder'
                   else 'Pedido ' || req.ref || ': faltam 12 horas para responder' end
                 when 'panfilo_request_closed' then case l.lang
                   when 'en' then 'The member closed request ' || req.ref
                   when 'fr' then 'Le membre a clos la demande ' || req.ref
                   when 'es' then 'El miembro cerró la solicitud ' || req.ref
                   else 'O membro encerrou o pedido ' || req.ref end
                 when 'panfilo_adjustment_asked' then case l.lang
                   when 'en' then 'Request ' || req.ref || ': the member asks for an adjustment'
                   when 'fr' then 'Demande ' || req.ref || ' : le membre demande un ajustement'
                   when 'es' then 'Solicitud ' || req.ref || ': el miembro pide un ajuste'
                   else 'Pedido ' || req.ref || ': o membro pede um ajuste à sua proposta' end
                 when 'panfilo_quote' then case l.lang
                   when 'en' then 'Proposal from ' || f.who || ' for request ' || req.ref
                   when 'fr' then 'Proposition de ' || f.who || ' pour la demande ' || req.ref
                   when 'es' then 'Propuesta de ' || f.who || ' para la solicitud ' || req.ref
                   else 'Proposta de ' || f.who || ' para o pedido ' || req.ref end
                 when 'panfilo_quote_revised' then case l.lang
                   when 'en' then 'New proposal from ' || f.who || ' for request ' || req.ref
                   when 'fr' then 'Nouvelle proposition de ' || f.who || ' pour la demande ' || req.ref
                   when 'es' then 'Nueva propuesta de ' || f.who || ' para la solicitud ' || req.ref
                   else 'Nova proposta de ' || f.who || ' para o pedido ' || req.ref end
                 when 'panfilo_recipient_declined' then case l.lang
                   when 'en' then 'A specialist cannot take request ' || req.ref
                   when 'fr' then 'Un spécialiste ne peut pas accepter la demande ' || req.ref
                   when 'es' then 'Un especialista no puede aceptar la solicitud ' || req.ref
                   else 'Um especialista não pode aceitar o pedido ' || req.ref end
                 when 'panfilo_quote_expired' then case l.lang
                   when 'en' then 'A proposal for request ' || req.ref || ' expired'
                   when 'fr' then 'Une proposition pour la demande ' || req.ref || ' a expiré'
                   when 'es' then 'Una propuesta de la solicitud ' || req.ref || ' expiró'
                   else 'Uma proposta do pedido ' || req.ref || ' expirou' end
                 when 'panfilo_adjustment_kept' then case l.lang
                   when 'en' then f.who || ' keeps the proposal for request ' || req.ref
                   when 'fr' then f.who || ' maintient la proposition pour la demande ' || req.ref
                   when 'es' then f.who || ' mantiene la propuesta de la solicitud ' || req.ref
                   else f.who || ' mantém a proposta do pedido ' || req.ref end
                 when 'panfilo_request_expired' then case l.lang
                   when 'en' then 'Request ' || req.ref || ' closed without an accepted proposal'
                   when 'fr' then 'La demande ' || req.ref || ' a été close sans proposition acceptée'
                   when 'es' then 'La solicitud ' || req.ref || ' cerró sin propuesta aceptada'
                   else 'O pedido ' || req.ref || ' fechou sem proposta aceite' end
               end as title,
               case e.kind
                 when 'panfilo_request' then case l.lang
                   when 'en' then 'Reply by ' || f.due || ' in your Professional Hub, under Panfilo.ai.'
                   when 'fr' then 'Répondez avant le ' || f.due || ' dans votre Hub Professionnel, sous Panfilo.ai.'
                   when 'es' then 'Responda antes del ' || f.due || ' en su Hub Profesional, en Panfilo.ai.'
                   else 'Responda até ' || f.due || ' no seu Hub Profissional, em Panfilo.ai.' end
                 when 'panfilo_request_reminder' then case l.lang
                   when 'en' then 'The request closes at ' || f.due || '. Send a proposal or decline it in your Professional Hub.'
                   when 'fr' then 'La demande se ferme le ' || f.due || '. Envoyez une proposition ou refusez-la dans votre Hub Professionnel.'
                   when 'es' then 'La solicitud se cierra el ' || f.due || '. Envíe una propuesta o rechácela en su Hub Profesional.'
                   else 'O pedido fecha às ' || f.due || '. Envie uma proposta ou recuse-o no seu Hub Profissional.' end
                 when 'panfilo_request_closed' then case l.lang
                   when 'en' then 'The request no longer needs an answer. It stays in your archive without the member''s text.'
                   when 'fr' then 'La demande n''a plus besoin de réponse. Elle reste dans vos archives, sans le texte du membre.'
                   when 'es' then 'La solicitud ya no necesita respuesta. Queda en su archivo sin el texto del miembro.'
                   else 'O pedido já não precisa de resposta. Fica no seu arquivo, sem o texto do membro.' end
                 when 'panfilo_adjustment_asked' then case l.lang
                   when 'en' then 'Reply by ' || f.due || ': send a new proposal, keep yours or decline.'
                   when 'fr' then 'Répondez avant le ' || f.due || ' : envoyez une nouvelle proposition, maintenez la vôtre ou refusez.'
                   when 'es' then 'Responda antes del ' || f.due || ': envíe una nueva propuesta, mantenga la suya o rechace.'
                   else 'Responda até ' || f.due || ': envie uma nova proposta, mantenha a sua ou recuse.' end
                 when 'panfilo_quote' then case l.lang
                   when 'en' then f.price || ' · ' || f.length || ', valid until ' || f.valid || '. Compare the proposals under My bookings, Proposals.'
                   when 'fr' then f.price || ' · ' || f.length || ', valable jusqu''au ' || f.valid || '. Comparez les propositions dans Mes réservations, Propositions.'
                   when 'es' then f.price || ' · ' || f.length || ', válida hasta el ' || f.valid || '. Compare las propuestas en Mis reservas, Propuestas.'
                   else f.price || ' · ' || f.length || ', válida até ' || f.valid || '. Compare as propostas em As minhas marcações, Propostas.' end
                 when 'panfilo_quote_revised' then case l.lang
                   when 'en' then f.price || ' · ' || f.length || ', valid until ' || f.valid || '. It replaces the previous one.'
                   when 'fr' then f.price || ' · ' || f.length || ', valable jusqu''au ' || f.valid || '. Elle remplace la précédente.'
                   when 'es' then f.price || ' · ' || f.length || ', válida hasta el ' || f.valid || '. Sustituye a la anterior.'
                   else f.price || ' · ' || f.length || ', válida até ' || f.valid || '. Substitui a anterior.' end
                 -- Never "the request stays open": the last decline also closes it, and that notice follows.
                 when 'panfilo_recipient_declined' then case l.lang
                   when 'en' then 'You can ask Panfilo.ai for other specialists.'
                   when 'fr' then 'Vous pouvez demander d''autres spécialistes à Panfilo.ai.'
                   when 'es' then 'Puede pedir otros especialistas a Panfilo.ai.'
                   else 'Pode pedir ao Panfilo.ai outros especialistas.' end
                 when 'panfilo_quote_expired' then case l.lang
                   when 'en' then 'The proposal from ' || f.who || ' can no longer be accepted. You can ask Panfilo.ai for other specialists.'
                   when 'fr' then 'La proposition de ' || f.who || ' ne peut plus être acceptée. Vous pouvez demander d''autres spécialistes à Panfilo.ai.'
                   when 'es' then 'La propuesta de ' || f.who || ' ya no puede aceptarse. Puede pedir otros especialistas a Panfilo.ai.'
                   else 'A proposta de ' || f.who || ' já não pode ser aceite. Pode pedir ao Panfilo.ai outros especialistas.' end
                 when 'panfilo_adjustment_kept' then case l.lang
                   when 'en' then f.price || ' · ' || f.length || ', valid until ' || f.valid || '. You can accept it or ask Panfilo.ai for other specialists.'
                   when 'fr' then f.price || ' · ' || f.length || ', valable jusqu''au ' || f.valid || '. Vous pouvez l''accepter ou demander d''autres spécialistes à Panfilo.ai.'
                   when 'es' then f.price || ' · ' || f.length || ', válida hasta el ' || f.valid || '. Puede aceptarla o pedir otros especialistas a Panfilo.ai.'
                   else f.price || ' · ' || f.length || ', válida até ' || f.valid || '. Pode aceitá-la ou pedir ao Panfilo.ai outros especialistas.' end
                 when 'panfilo_request_expired' then case l.lang
                   when 'en' then 'You can ask Panfilo.ai for other specialists.'
                   when 'fr' then 'Vous pouvez demander d''autres spécialistes à Panfilo.ai.'
                   when 'es' then 'Puede pedir otros especialistas a Panfilo.ai.'
                   else 'Pode pedir ao Panfilo.ai outros especialistas.' end
               end as content
      ) t
     where t.title is not null
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*)::integer from ins;
$$;
revoke all on function public.panfilo_notifications_write(text[], uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.panfilo_notifications_write(text[], uuid[], uuid[]) to service_role;

-- Closes a request for good — booked (the others were not chosen), withdrawn by the member, or
-- expired — and every live recipient and active proposal with it, in one statement per table, with
-- the trail and the notices: the specialists hear that a withdrawn or booked request is closed, the
-- member that an expired one closed with nothing accepted. A request that is not open is left as it is.
create or replace function public.panfilo_request_close(p_request_id uuid, p_status text, p_actor_kind text, p_actor_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_recipient_status text := case p_status when 'withdrawn' then 'withdrawn' when 'booked' then 'not_chosen' else 'expired' end;
  v_member uuid;
  v_recipients uuid[];
begin
  if p_status not in ('booked', 'withdrawn', 'expired') then
    raise exception 'panfilo_request_close: % is not a closing status', p_status using errcode = '22023';
  end if;
  update public.panfilo_requests
     set status = p_status, closed_at = now()
   where id = p_request_id and status = 'open'
  returning member_id into v_member;
  if v_member is null then
    return;
  end if;

  with live as (
    update public.panfilo_request_recipients r
       set status = v_recipient_status, closed_at = now()
     where r.request_id = p_request_id and r.status in ('sent', 'seen', 'quoted', 'adjustment_requested')
    returning r.id
  )
  select array_agg(live.id) into v_recipients from live;
  v_recipients := coalesce(v_recipients, '{}'::uuid[]);

  update public.panfilo_quotes q
     set status = v_recipient_status
   where q.recipient_id = any (v_recipients) and q.status = 'active';

  insert into public.panfilo_case_events (request_id, recipient_id, actor_kind, actor_id, event)
  select p_request_id, r.id, p_actor_kind, p_actor_id, v_recipient_status from unnest(v_recipients) as r(id)
  union all
  select p_request_id, null, p_actor_kind, p_actor_id, p_status where p_status in ('withdrawn', 'expired');

  if p_status in ('withdrawn', 'booked') then
    perform public.panfilo_notifications_write(
      array_fill('panfilo_request_closed'::text, array[cardinality(v_recipients)]),
      array_fill(p_request_id, array[cardinality(v_recipients)]),
      v_recipients);
  else
    perform public.panfilo_notifications_write(array['panfilo_request_expired'], array[p_request_id], array[null::uuid]);
  end if;
end;
$$;
revoke all on function public.panfilo_request_close(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.panfilo_request_close(uuid, text, text, uuid) to service_role;

-- A member's requests as the member reads them, newest first: every recipient with its proposals.
-- The specialist's identity is public (name, verified, and the owner for the member's own screens);
-- the specialist's reason for declining never leaves the database. p_limit null means every request
-- (the member's export); p_owner_ids false leaves the owner out of it.
create or replace function public.panfilo_requests_of(p_member_id uuid, p_request_id uuid, p_limit integer, p_owner_ids boolean)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', req.id, 'ref', req.ref, 'status', req.status, 'title', req.title, 'brief', req.brief,
           'case_type', req.case_type, 'help_kind', req.help_kind, 'country_code', req.country_code, 'language', req.language,
           'mode_wanted', req.mode_wanted, 'time_window', req.time_window, 'strategy', req.strategy, 'sensitive', req.sensitive,
           'created_at', req.created_at, 'expires_at', req.expires_at, 'closed_at', req.closed_at,
           'recipients', coalesce((
             select jsonb_agg((jsonb_build_object(
                      'id', r.id, 'business_id', r.business_id,
                      'business_name', coalesce(nullif(bp.business_name, ''), nullif(bp.name, '')),
                      'verified', coalesce(bp.is_verified, false),
                      'rank', r.rank, 'reasons', to_jsonb(r.reasons), 'status', r.status,
                      'seen_at', r.seen_at, 'answer_due_at', r.answer_due_at,
                      'adj_target_price', r.adj_target_price, 'adj_target_minutes', r.adj_target_minutes,
                      'adj_other_times', r.adj_other_times, 'adj_requested_at', r.adj_requested_at, 'adj_answer', r.adj_answer,
                      'quotes', coalesce((
                        select jsonb_agg(jsonb_build_object(
                                 'id', q.id, 'version', q.version, 'status', q.status, 'price', q.price, 'currency', q.currency,
                                 'price_includes_taxes', q.price_includes_taxes, 'duration_minutes', q.duration_minutes, 'mode', q.mode,
                                 'panfilo_may_book', q.panfilo_may_book, 'proposed_times', to_jsonb(q.proposed_times), 'time_zone', q.time_zone,
                                 'turnaround_value', q.turnaround_value, 'turnaround_unit', q.turnaround_unit, 'note', q.note,
                                 'valid_until', q.valid_until, 'booking_id', q.booking_id, 'created_at', q.created_at) order by q.version)
                          from public.panfilo_quotes q where q.recipient_id = r.id), '[]'::jsonb))
                    || case when p_owner_ids then jsonb_build_object('owner_id', bp.owner_id) else '{}'::jsonb end) order by r.rank)
               from public.panfilo_request_recipients r
               left join public.business_profiles bp on bp.id = r.business_id
              where r.request_id = req.id), '[]'::jsonb)
         ) order by req.created_at desc, req.id desc), '[]'::jsonb)
    from (
      select x.* from public.panfilo_requests x
       where x.member_id = p_member_id and (p_request_id is null or x.id = p_request_id)
       order by x.created_at desc, x.id desc
       limit p_limit
    ) req;
$$;
revoke all on function public.panfilo_requests_of(uuid, uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.panfilo_requests_of(uuid, uuid, integer, boolean) to service_role;

-- A request as the specialist's inbox shows it: the pseudonym, the case, the member's title, the
-- deadline, their own answer. Never the member — no id, name, photo or e-mail — and the brief only
-- when the request is opened (p_with_brief), never in a list. "comparison" says other specialists
-- were asked, never who. The member's words (title and brief) only while the specialist may still
-- act on the request, or holds the booking it became: once withdrawn, declined, expired or booked
-- elsewhere it stays in the archive without them, as the closing notice says.
create or replace function public.panfilo_inbox_item(p_recipient_id uuid, p_with_brief boolean)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
           'recipient_id', r.id, 'request_ref', req.ref, 'status', r.status,
           'case_type', req.case_type, 'help_kind', req.help_kind, 'country_code', req.country_code, 'language', req.language,
           'mode_wanted', req.mode_wanted, 'time_window', req.time_window, 'comparison', req.strategy = 'compare', 'sensitive', req.sensitive,
           'title', case when w.member_text then req.title end, 'created_at', r.created_at, 'answer_due_at', r.answer_due_at,
           'seen_at', r.seen_at, 'answered_at', r.answered_at, 'closed_at', r.closed_at,
           'adj', case when r.adj_requested_at is not null then jsonb_build_object(
                    'target_price', r.adj_target_price, 'target_minutes', r.adj_target_minutes, 'other_times', r.adj_other_times,
                    'requested_at', r.adj_requested_at, 'answer', r.adj_answer) end,
           'quote', (select jsonb_build_object(
                       'id', q.id, 'version', q.version, 'status', q.status, 'price', q.price, 'currency', q.currency,
                       'price_includes_taxes', q.price_includes_taxes, 'duration_minutes', q.duration_minutes, 'mode', q.mode,
                       'proposed_times', to_jsonb(q.proposed_times), 'time_zone', q.time_zone, 'panfilo_may_book', q.panfilo_may_book,
                       'validity_hours', q.validity_hours, 'valid_until', q.valid_until,
                       'turnaround_value', q.turnaround_value, 'turnaround_unit', q.turnaround_unit, 'note', q.note)
                       from public.panfilo_quotes q where q.recipient_id = r.id order by q.version desc limit 1))
         || case when p_with_brief then jsonb_build_object('brief', case when w.member_text then req.brief end) else '{}'::jsonb end
    from public.panfilo_request_recipients r
    join public.panfilo_requests req on req.id = r.request_id
    cross join lateral (
      select r.status in ('sent', 'seen', 'quoted', 'adjustment_requested', 'accepted') as member_text
    ) w
   where r.id = p_recipient_id;
$$;
revoke all on function public.panfilo_inbox_item(uuid, boolean) from public, anon, authenticated;
grant execute on function public.panfilo_inbox_item(uuid, boolean) to service_role;

-- The notice the Terms owe ("os especialistas serão informados") when requests open: one in-app row
-- per active verified page whose owner is not blocked, in the owner's language, never e-mailed, once
-- per page for ever. Only postgres may call it (docs/runbooks/panfilo-mode.md); no ledger row, the
-- dedupe key is the record. This migration itself queues nothing.
create or replace function public.panfilo_mode_open_queue(p_send_at timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
begin
  if p_send_at < now() - interval '1 minute' then
    raise exception 'p_send_at is in the past' using errcode = '22023';
  end if;
  with recipients as (
    select bp.id as business_id, bp.owner_id,
           case when coalesce(nullif(btrim(p.preferred_language), ''), nullif(btrim(p.language), '')) in ('en', 'pt', 'fr', 'es')
                then coalesce(nullif(btrim(p.preferred_language), ''), nullif(btrim(p.language), ''))
                else 'pt' end as lang
      from public.business_profiles bp
      join public.profiles p on p.id = bp.owner_id
     where bp.status = 'active'
       and coalesce(bp.is_verified, false)
       and not public.business_account_blocked(bp.owner_id)
  ), ins as (
    insert into public.notifications (user_id, business_id, type, title, content, status, scheduled_for, dedupe_key, email_status, link_path)
    select r.owner_id, r.business_id, 'panfilo_mode_open',
           case r.lang
             when 'en' then 'Panfilo.ai requests are open'
             when 'fr' then 'Les demandes Panfilo.ai sont ouvertes'
             when 'es' then 'Las solicitudes de Panfilo.ai están abiertas'
             else 'Os pedidos do Panfilo.ai estão abertos'
           end,
           case r.lang
             when 'en' then 'Members can now ask you for proposals through Panfilo.ai. Each request reaches your Professional Hub, under Panfilo.ai, in the app, with 48 hours to send a proposal or decline. You can switch the mode off, choose the formats, limit the requests per week or pause it there.'
             when 'fr' then 'Les membres peuvent désormais vous demander des propositions via Panfilo.ai. Chaque demande arrive dans votre Hub Professionnel, sous Panfilo.ai, dans l''application, avec 48 heures pour envoyer une proposition ou refuser. Vous pouvez y désactiver le mode, choisir les formats, limiter les demandes par semaine ou le mettre en pause.'
             when 'es' then 'Los miembros ya pueden pedirle propuestas a través de Panfilo.ai. Cada solicitud llega a su Hub Profesional, en Panfilo.ai, en la app, con 48 horas para enviar una propuesta o rechazar. Allí puede desactivar el modo, elegir los formatos, limitar las solicitudes por semana o pausarlo.'
             else 'Os membros já podem pedir-lhe propostas através do Panfilo.ai. Cada pedido chega ao seu Hub Profissional, em Panfilo.ai, na app, com 48 horas para enviar uma proposta ou recusar. Aí pode desligar o modo, escolher os formatos, limitar os pedidos por semana ou pausá-lo.'
           end,
           'pending', p_send_at, 'panfilo_mode_open:' || r.business_id::text, 'skip', '/dashboard?section=panfilo'
      from recipients r
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_count from ins;
  return v_count;
end;
$$;
-- postgres alone: not the Worker's service role, not a member, nobody.
revoke all on function public.panfilo_mode_open_queue(timestamptz) from public, anon, authenticated, service_role;

-- ── 9. The member's functions ──────────────────────────────────────────────────────────────────

-- Which of these pages may receive a request from the caller for this kind of case, now, in the
-- order asked, with the facts the ranking reads (the owner's public profile, the ISO country,
-- the languages, the verified reviews, the page's age). An ineligible page is simply absent — no
-- reason is ever given. "open" says whether requests can reach anyone at all.
create or replace function public.panfilo_case_candidates(p_business_ids uuid[], p_case_type text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_candidates jsonb;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to ask specialists.');
  end if;
  if p_business_ids is null or cardinality(p_business_ids) not between 1 and 20 then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Ask about 1 to 20 specialists.', 'business_ids');
  end if;
  if p_case_type is null or p_case_type not in ('no_listed_service', 'document_review', 'legal_review') then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Name the kind of case.', 'case_type');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', bp.id, 'owner_id', bp.owner_id,
           'name', coalesce(nullif(bp.business_name, ''), nullif(bp.name, '')),
           'avatar_url', pr.avatar_url, 'verified', coalesce(bp.is_verified, false),
           'country', pcc.iso2, 'languages', to_jsonb(coalesce(pr.spoken_languages, '{}'::text[])),
           'rating_avg', rv.avg, 'rating_count', rv.n, 'created_at', bp.created_at) order by i.ord), '[]'::jsonb)
    into v_candidates
    from (select x.id, min(x.ord) as ord from unnest(p_business_ids) with ordinality as x(id, ord) group by x.id) i
    join public.business_profiles bp on bp.id = i.id
    left join public.profiles pr on pr.id = bp.owner_id
    left join public.path_country_codes pcc on pcc.country_id = bp.country_id
    cross join lateral (select round(avg(r.rating)::numeric, 1) as avg, count(*) as n
                          from public.reviews r where r.business_id = bp.id and r.rating is not null) rv
   where public.panfilo_specialist_eligible(bp.id, v_uid, p_case_type) is true;

  return jsonb_build_object(
    'open', jsonb_array_length(v_candidates) > 0 or coalesce(public.panfilo_negotiation_open(p_business_ids[1]), false),
    'candidates', v_candidates);
end;
$$;
revoke all on function public.panfilo_case_candidates(uuid[], text) from public, anon, authenticated;
grant execute on function public.panfilo_case_candidates(uuid[], text) to authenticated, service_role;

-- The card the member confirmed becomes a request: the text, the recipients (1 to 3), the case, and
-- the client key the Worker derived from the card, so a replayed confirmation finds its request.
-- In order: the shape of every key; the text (clean, no contact, not the member's own name); the
-- replay; the opening; the member's gates (compliance, ban); the member's caps under the member's
-- lock (2 open, 3 in 24 hours, withdrawn ones not counted); the pages' locks in sorted order and the
-- eligibility of every page re-read under them, all or nothing, with one generic refusal; then the
-- rows, the trail and one notice per specialist.
create or replace function public.panfilo_request_create(p_payload jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  c_keys constant text[] := array['specialist_ids', 'title', 'brief', 'case_type', 'help_kind', 'country_code', 'language',
                                  'mode_wanted', 'time_window', 'sensitive', 'reasons', 'client_key', 'card_version'];
  c_reasons constant text[] := array['exact_kind', 'verified', 'rating', 'country', 'language'];
  v_uid uuid := auth.uid();
  v_key text;
  v_ids uuid[];
  v_sorted text[];
  v_title text;
  v_brief text;
  v_case_type text;
  v_help_kind text;
  v_country text;
  v_language text;
  v_mode text;
  v_window text;
  v_sensitive boolean;
  v_client_key text;
  v_name text;
  v_id uuid;
  v_ref text;
  v_constraint text;
  v_business uuid;
  v_reasons jsonb;
  v_recipients uuid[];
  i integer;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to ask specialists.');
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Send the request as an object.', 'payload');
  end if;
  select k into v_key from jsonb_object_keys(p_payload) k where k <> all (c_keys) limit 1;
  if v_key is not null then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Unknown field.', v_key);
  end if;

  -- The recipients: 1 to 3 distinct ids.
  if jsonb_typeof(p_payload -> 'specialist_ids') is distinct from 'array'
     or jsonb_array_length(p_payload -> 'specialist_ids') not between 1 and 3
     or exists (select 1 from jsonb_array_elements(p_payload -> 'specialist_ids') e
                 where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Choose 1 to 3 specialists.', 'specialist_ids');
  end if;
  select array_agg((e #>> '{}')::uuid order by o) into v_ids from jsonb_array_elements(p_payload -> 'specialist_ids') with ordinality as x(e, o);
  if cardinality(v_ids) <> (select count(distinct u) from unnest(v_ids) u) then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Each specialist once.', 'specialist_ids');
  end if;

  -- The facts: each a known value.
  if jsonb_typeof(p_payload -> 'title') is distinct from 'string' or jsonb_typeof(p_payload -> 'brief') is distinct from 'string' then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Write a title and a brief.',
                                  case when jsonb_typeof(p_payload -> 'title') is distinct from 'string' then 'title' else 'brief' end);
  end if;
  v_title := btrim(p_payload ->> 'title');
  v_brief := btrim(p_payload ->> 'brief');
  v_case_type := case when jsonb_typeof(p_payload -> 'case_type') = 'string' then p_payload ->> 'case_type' end;
  if v_case_type is null or v_case_type not in ('no_listed_service', 'document_review', 'legal_review') then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Name the kind of case.', 'case_type');
  end if;
  v_help_kind := case when jsonb_typeof(p_payload -> 'help_kind') = 'string' then p_payload ->> 'help_kind' end;
  if v_help_kind is null or v_help_kind not in ('lawyer', 'translator', 'consultant', 'agency', 'language', 'visa', 'banking') then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Name the kind of help.', 'help_kind');
  end if;
  v_country := case when jsonb_typeof(p_payload -> 'country_code') = 'string' then p_payload ->> 'country_code' end;
  if v_country is null or v_country !~ '^[A-Z]{2}$' then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Name the country as an ISO code.', 'country_code');
  end if;
  v_language := case when jsonb_typeof(p_payload -> 'language') = 'string' then p_payload ->> 'language' end;
  if v_language is null or v_language not in ('pt', 'en', 'fr', 'es') then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Name the language.', 'language');
  end if;
  v_mode := case when jsonb_typeof(p_payload -> 'mode_wanted') = 'string' then p_payload ->> 'mode_wanted' end;
  if v_mode is null or v_mode not in ('standard', 'video', 'any') then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Name the mode wanted.', 'mode_wanted');
  end if;
  v_window := case when jsonb_typeof(p_payload -> 'time_window') = 'string' then p_payload ->> 'time_window' end;
  if v_window is null or v_window not in ('this_week', 'two_weeks', 'month', 'flexible') then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Name the time window.', 'time_window');
  end if;
  if jsonb_typeof(p_payload -> 'sensitive') is distinct from 'boolean' then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Say whether the case is sensitive.', 'sensitive');
  end if;
  v_sensitive := (p_payload ->> 'sensitive')::boolean;
  v_reasons := coalesce(p_payload -> 'reasons', '{}'::jsonb);
  if jsonb_typeof(v_reasons) <> 'object'
     or exists (select 1 from jsonb_each(v_reasons) e
                 where e.key::text <> all (array(select u::text from unnest(v_ids) u))
                    or jsonb_typeof(e.value) <> 'array'
                    or jsonb_array_length(e.value) > 6
                    or exists (select 1 from jsonb_array_elements(e.value) c where jsonb_typeof(c) <> 'string' or (c #>> '{}') <> all (c_reasons))) then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'The reasons are codes, per specialist asked.', 'reasons');
  end if;
  v_client_key := case when jsonb_typeof(p_payload -> 'client_key') = 'string' then p_payload ->> 'client_key' end;
  if v_client_key is null or v_client_key !~ '^[0-9a-f]{64}$' then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'The client key is a SHA-256 in hex.', 'client_key');
  end if;
  if p_payload ->> 'card_version' is distinct from 'quote_request@1' then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Unknown card.', 'card_version');
  end if;

  -- The text: clean, within bounds, no way to meet off the platform, and not the member's own name.
  if public.panfilo_text_ok(v_title, 3, 80) is not true then
    perform public.booking_refuse(422, 'panfilo_text_contact', 'The title has a link, a contact or an invalid character.', 'title');
  end if;
  if public.panfilo_text_ok(v_brief, 20, 1200) is not true then
    perform public.booking_refuse(422, 'panfilo_text_contact', 'The brief has a link, a contact or an invalid character.', 'brief');
  end if;
  select nullif(btrim(p.full_name), '') into v_name from public.profiles p where p.id = v_uid;
  if char_length(coalesce(v_name, '')) >= 3
     and (v_title || E'\n' || v_brief) ~* ('\m' || regexp_replace(v_name, '([^[:alnum:][:space:]])', '\\\1', 'g') || '\M') then
    perform public.booking_refuse(422, 'panfilo_text_contact', 'The text names you: the specialist sees your name only when you accept a proposal.', 'brief');
  end if;

  -- A replayed confirmation (the same card, within its token's life) is the request it already made.
  select r.id into v_id from public.panfilo_requests r where r.member_id = v_uid and r.client_key = v_client_key and r.status = 'open';
  if v_id is not null then
    return public.panfilo_requests_mine(v_id, 1);
  end if;

  if not exists (select 1 from unnest(v_ids) u where public.panfilo_negotiation_open(u) is true) then
    perform public.booking_refuse(409, 'panfilo_closed', 'Requests to specialists are not open yet.');
  end if;
  if public.has_pending_compliance() is true then
    perform public.booking_refuse(423, 'compliance_pending', 'Complete the pending compliance request first.');
  end if;
  if public.business_account_blocked(v_uid) is true then
    perform public.booking_refuse(403, 'account_blocked', 'This account cannot ask specialists.');
  end if;

  -- The member's caps, under the member's own lock (two confirmations at once count each other).
  perform pg_advisory_xact_lock(hashtextextended('panfilo-member:' || v_uid::text, 0));
  if (select count(*) from public.panfilo_requests r where r.member_id = v_uid and r.status = 'open') >= 2 then
    perform public.booking_refuse(409, 'panfilo_limit_open', 'Two requests may be open at a time.');
  end if;
  if (select count(*) from public.panfilo_requests r
       where r.member_id = v_uid and r.status <> 'withdrawn' and r.created_at > now() - interval '24 hours') >= 3 then
    perform public.booking_refuse(409, 'panfilo_limit_daily', 'Three requests a day.');
  end if;

  -- The pages' locks in sorted order, then everything about them is read again under the locks.
  select array_agg(u::text order by u::text) into v_sorted from unnest(v_ids) u;
  for i in 1 .. cardinality(v_sorted) loop
    perform pg_advisory_xact_lock(hashtextextended('panfilo:' || v_sorted[i], 0));
  end loop;
  select r.id into v_id from public.panfilo_requests r where r.member_id = v_uid and r.client_key = v_client_key and r.status = 'open';
  if v_id is not null then
    return public.panfilo_requests_mine(v_id, 1);
  end if;
  foreach v_business in array v_ids loop
    if public.panfilo_specialist_eligible(v_business, v_uid, v_case_type) is not true then
      perform public.booking_refuse(409, 'panfilo_recipient_unavailable', 'A specialist is no longer available.');
    end if;
  end loop;

  -- The pseudonym: six characters of a hash, drawn again on the rare collision.
  for i in 1 .. 5 loop
    v_ref := 'P-' || upper(left(md5(gen_random_uuid()::text), 6));
    begin
      insert into public.panfilo_requests (ref, member_id, case_type, help_kind, country_code, language, title, brief, mode_wanted, time_window,
                                           strategy, sensitive, consent, client_key, expires_at)
      values (v_ref, v_uid, v_case_type, v_help_kind, v_country, v_language, v_title, v_brief, v_mode, v_window,
              case when cardinality(v_ids) = 1 then 'single' else 'compare' end, v_sensitive,
              jsonb_build_object(
                'card_version', 'quote_request@1',
                'language', v_language,
                'content_sha256', encode(sha256(convert_to(
                  v_title || E'\n' || v_brief || E'\n' || array_to_string(v_sorted, ',') || E'\n'
                  || v_case_type || '|' || v_help_kind || '|' || v_country || '|' || v_mode || '|' || v_window || '|' || v_sensitive::text || '|' || v_language,
                  'UTF8')), 'hex'),
                'confirmed_at', now(),
                'recipients', to_jsonb(v_sorted)),
              v_client_key, now() + interval '14 days')
      returning id into v_id;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint <> 'panfilo_requests_ref_key' or i = 5 then
        raise;
      end if;
    end;
  end loop;

  with ins as (
    insert into public.panfilo_request_recipients (request_id, business_id, member_id, owner_id, rank, reasons, answer_due_at)
    select v_id, bp.id, v_uid, bp.owner_id, x.ord,
           coalesce((select array_agg(c #>> '{}') from jsonb_array_elements(v_reasons -> bp.id::text) c), '{}'::text[]),
           now() + interval '48 hours'
      from unnest(v_ids) with ordinality as x(id, ord)
      join public.business_profiles bp on bp.id = x.id
    returning id, rank
  ), trail as (
    insert into public.panfilo_case_events (request_id, recipient_id, actor_kind, actor_id, event, facts)
    select v_id, ins.id, 'member', v_uid, 'created', jsonb_build_object('rank', ins.rank) from ins
    union all
    select v_id, null, 'member', v_uid, 'created', jsonb_build_object('recipients', cardinality(v_ids), 'sensitive', v_sensitive)
    returning recipient_id
  )
  select array_agg(recipient_id) filter (where recipient_id is not null) into v_recipients from trail;
  perform public.panfilo_notifications_write(
    array_fill('panfilo_request'::text, array[cardinality(v_recipients)]),
    array_fill(v_id, array[cardinality(v_recipients)]),
    v_recipients);

  return public.panfilo_requests_mine(v_id, 1);
end;
$$;
revoke all on function public.panfilo_request_create(jsonb) from public, anon, authenticated;
grant execute on function public.panfilo_request_create(jsonb) to authenticated, service_role;

-- The caller's own requests, newest first (one when p_request_id is given — someone else's is simply
-- absent), and how many are open.
create or replace function public.panfilo_requests_mine(p_request_id uuid default null, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to see your requests.');
  end if;
  if p_limit is null or p_limit not between 1 and 20 then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Ask for 1 to 20 requests.', 'limit');
  end if;
  return jsonb_build_object(
    'requests', public.panfilo_requests_of(v_uid, p_request_id, p_limit, true),
    'open_count', (select count(*) from public.panfilo_requests r where r.member_id = v_uid and r.status = 'open'));
end;
$$;
revoke all on function public.panfilo_requests_mine(uuid, integer) from public, anon, authenticated;
grant execute on function public.panfilo_requests_mine(uuid, integer) to authenticated, service_role;

-- The member takes a request back: the specialists lose the text at once and hear it is closed.
-- Never gated, never throttled (leaving must stay possible); a request already closed stays as it is.
create or replace function public.panfilo_request_withdraw(p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_status text;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to withdraw a request.');
  end if;
  select r.status into v_status from public.panfilo_requests r where r.id = p_request_id and r.member_id = v_uid for update;
  if v_status is null then
    perform public.booking_refuse(404, 'panfilo_request_unavailable', 'No such request.');
  end if;
  if v_status = 'open' then
    perform public.panfilo_request_close(p_request_id, 'withdrawn', 'member', v_uid);
  end if;
  return public.panfilo_requests_mine(p_request_id, 1);
end;
$$;
revoke all on function public.panfilo_request_withdraw(uuid) from public, anon, authenticated;
grant execute on function public.panfilo_request_withdraw(uuid) to authenticated, service_role;

-- Everything the platform holds about the caller's requests, for the account export: every request
-- with its recipients (the specialists' public names, not their owners) and proposals, and the
-- member's own steps in the trail (and the system's).
create or replace function public.panfilo_requests_export_mine()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to export your requests.');
  end if;
  -- The member's own actions and what the system did to the request as a whole (expired). What the
  -- system did to one specialist's part of it stays out: it would say why that specialist left.
  return jsonb_build_object(
    'requests', public.panfilo_requests_of(v_uid, null, null, false),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('request_ref', req.ref, 'event', e.event, 'actor_kind', e.actor_kind, 'facts', e.facts, 'created_at', e.created_at)
                       order by e.id)
        from public.panfilo_case_events e
        join public.panfilo_requests req on req.id = e.request_id
       where req.member_id = v_uid and (e.actor_id = v_uid or (e.actor_kind = 'system' and e.recipient_id is null))), '[]'::jsonb));
end;
$$;
revoke all on function public.panfilo_requests_export_mine() from public, anon, authenticated;
grant execute on function public.panfilo_requests_export_mine() to authenticated, service_role;

-- The caller erases their requests (the account's "delete my AI data"): open ones are withdrawn
-- (the specialists hear it), those that never led to a booking are deleted, those that did keep the
-- booking's facts and lose the text. Never gated; safe to repeat.
create or replace function public.panfilo_requests_erase_mine()
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_withdrawn integer := 0;
  v_redacted integer;
  v_deleted integer;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to erase your requests.');
  end if;
  for v_id in select r.id from public.panfilo_requests r where r.member_id = v_uid and r.status = 'open' order by r.created_at, r.id for update loop
    perform public.panfilo_request_close(v_id, 'withdrawn', 'member', v_uid);
    v_withdrawn := v_withdrawn + 1;
  end loop;

  with booked as (
    select req.id from public.panfilo_requests req
     where req.member_id = v_uid and req.redacted_at is null
       and exists (select 1 from public.panfilo_request_recipients r join public.panfilo_quotes q on q.recipient_id = r.id
                    where r.request_id = req.id and q.status = 'accepted')
     order by req.id
       for update
  ), redacted as (
    update public.panfilo_requests p
       set brief = null, title = null, redacted_at = now()
      from booked
     where p.id = booked.id
    returning p.id
  ), trail as (
    insert into public.panfilo_case_events (request_id, actor_kind, actor_id, event, facts)
    select redacted.id, 'member', v_uid, 'erased', jsonb_build_object('redacted', true) from redacted
    returning 1
  )
  select count(*) into v_redacted from trail;

  with gone as (
    delete from public.panfilo_requests req
     where req.member_id = v_uid
       and not exists (select 1 from public.panfilo_request_recipients r join public.panfilo_quotes q on q.recipient_id = r.id
                        where r.request_id = req.id and q.status = 'accepted')
    returning req.id
  ), trail as (
    insert into public.panfilo_case_events (request_id, actor_kind, actor_id, event, facts)
    select gone.id, 'member', v_uid, 'erased', jsonb_build_object('deleted', true) from gone
    returning 1
  )
  select count(*) into v_deleted from trail;

  return jsonb_build_object('withdrawn', v_withdrawn, 'deleted', v_deleted, 'redacted', v_redacted);
end;
$$;
revoke all on function public.panfilo_requests_erase_mine() from public, anon, authenticated;
grant execute on function public.panfilo_requests_erase_mine() to authenticated, service_role;

-- ── 10. The specialist's functions ─────────────────────────────────────────────────────────────
-- The business is the caller's own page, resolved here (hub_owned_business_id); no function takes a
-- business id. A recipient of another page and a missing one answer the same 404.

-- The inbox, one view at a time: new (to answer), answered (a proposal stands), archive (closed);
-- newest first, by cursor. With the counts of the first two views and the week's capacity.
create or replace function public.panfilo_inbox(p_view text, p_limit integer default 30, p_cursor text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_statuses text[];
  v_cursor_at timestamptz;
  v_cursor_id uuid;
  v_page uuid[];
  v_last record;
  v_next text;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to see your requests.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;
  if p_view is null or p_view not in ('new', 'answered', 'archive') then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Choose a view.', 'view');
  end if;
  if p_limit is null or p_limit not between 1 and 30 then
    perform public.booking_refuse(422, 'panfilo_request_invalid', 'Ask for 1 to 30 requests.', 'limit');
  end if;
  if p_cursor is not null then
    if p_cursor !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?[+-][0-9]{2}(:?[0-9]{2})?\|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      perform public.booking_refuse(422, 'panfilo_request_invalid', 'Unreadable cursor.', 'cursor');
    end if;
    begin
      v_cursor_at := split_part(p_cursor, '|', 1)::timestamptz;
    exception when invalid_datetime_format or datetime_field_overflow then
      perform public.booking_refuse(422, 'panfilo_request_invalid', 'Unreadable cursor.', 'cursor');
    end;
    v_cursor_id := split_part(p_cursor, '|', 2)::uuid;
  end if;
  v_statuses := case p_view
    when 'new' then array['sent', 'seen', 'adjustment_requested']
    when 'answered' then array['quoted']
    else array['declined', 'expired', 'withdrawn', 'accepted', 'not_chosen']
  end;

  select coalesce(array_agg(q.id order by q.created_at desc, q.id desc), '{}'::uuid[]) into v_page
    from (
      select r.id, r.created_at from public.panfilo_request_recipients r
       where r.business_id = v_business and r.status = any (v_statuses)
         and (v_cursor_at is null or (r.created_at, r.id) < (v_cursor_at, v_cursor_id))
       order by r.created_at desc, r.id desc
       limit p_limit + 1
    ) q;
  if cardinality(v_page) > p_limit then
    v_page := v_page[1:p_limit];
    select r.id, r.created_at into v_last from public.panfilo_request_recipients r where r.id = v_page[p_limit];
    v_next := v_last.created_at::text || '|' || v_last.id::text;
  end if;

  return jsonb_build_object(
    'view', p_view,
    'items', coalesce((select jsonb_agg(public.panfilo_inbox_item(u.id, false) order by u.ord)
                         from unnest(v_page) with ordinality as u(id, ord)), '[]'::jsonb),
    'next_cursor', v_next,
    'counts', jsonb_build_object(
      'new', (select count(*) from public.panfilo_request_recipients r where r.business_id = v_business and r.status in ('sent', 'seen', 'adjustment_requested')),
      'answered', (select count(*) from public.panfilo_request_recipients r where r.business_id = v_business and r.status = 'quoted')),
    'capacity', jsonb_build_object(
      'used', (select count(*) from public.panfilo_request_recipients r where r.business_id = v_business and r.created_at > now() - interval '7 days'),
      'max', (select coalesce(m.weekly_capacity, 5) from (select 1) as one left join public.panfilo_mode_settings m on m.business_id = v_business)));
end;
$$;
revoke all on function public.panfilo_inbox(text, integer, text) from public, anon, authenticated;
grant execute on function public.panfilo_inbox(text, integer, text) to authenticated, service_role;

-- Opening a request shows the member's brief and marks it seen, once.
create or replace function public.panfilo_request_open(p_recipient_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_request_id uuid;
  v_status text;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to see your requests.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;
  select r.request_id into v_request_id from public.panfilo_request_recipients r where r.id = p_recipient_id and r.business_id = v_business;
  if v_request_id is null then
    perform public.booking_refuse(404, 'panfilo_request_unavailable', 'No such request.');
  end if;
  perform 1 from public.panfilo_requests req where req.id = v_request_id for update;
  select r.status into v_status from public.panfilo_request_recipients r where r.id = p_recipient_id for update;
  if v_status = 'sent' then
    update public.panfilo_request_recipients set status = 'seen', seen_at = now() where id = p_recipient_id;
    insert into public.panfilo_case_events (request_id, recipient_id, actor_kind, actor_id, event)
    values (v_request_id, p_recipient_id, 'specialist', v_uid, 'seen');
  end if;
  return public.panfilo_inbox_item(p_recipient_id, true);
end;
$$;
revoke all on function public.panfilo_request_open(uuid) from public, anon, authenticated;
grant execute on function public.panfilo_request_open(uuid) to authenticated, service_role;

-- The caller's own free times for a session of this length, to pick the proposed times from.
create or replace function public.panfilo_slots(p_minutes integer, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to see your free times.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;
  if p_minutes is null or p_minutes not in (15, 30, 45, 60, 75, 90, 120, 150, 180, 240) then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Choose a session length.', 'duration_minutes');
  end if;
  return jsonb_build_object(
    'time_zone', (select bp.timezone from public.business_profiles bp where bp.id = v_business),
    'session_minutes', p_minutes,
    'slots', coalesce((select jsonb_agg(c.starts_at order by c.starts_at) from public.panfilo_slot_candidates(v_business, p_minutes, p_from, p_to) c), '[]'::jsonb),
    'now', now());
end;
$$;
revoke all on function public.panfilo_slots(integer, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.panfilo_slots(integer, timestamptz, timestamptz) to authenticated, service_role;

-- The specialist's proposal: fixed keys, each typed and bounded, the price in an active currency with
-- its minor units (free stores no currency), the mode the request allows and video only while video
-- is open for the page, one to three distinct times that are free in the page's own agenda for this
-- length (under the agenda's lock, as a booking is), a validity of 24 hours, 72 hours or 7 days that
-- never outlives the first proposed time minus the notice, an optional note with no link or
-- contact. Version 1 once; version 2 replaces it once, before the member decides and before an
-- adjustment is answered. The same terms (the validity chosen, not the instant it gives) sent again
-- answer the proposal already made, with no new version and no new notice — and the answer "I keep my
-- proposal" to an adjustment only when the composer says it was opened on that adjustment
-- (answers_adjustment), never because a retry happened to arrive after the member asked.
create or replace function public.panfilo_quote_send(p_recipient_id uuid, p_terms jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  c_keys constant text[] := array['price', 'currency', 'price_includes_taxes', 'duration_minutes', 'mode', 'proposed_times',
                                  'panfilo_may_book', 'validity_hours', 'turnaround_value', 'turnaround_unit', 'note',
                                  'answers_adjustment'];
  v_uid uuid := auth.uid();
  v_business uuid;
  v_key text;
  v_request_id uuid;
  v_req public.panfilo_requests;
  v_r public.panfilo_request_recipients;
  v_active public.panfilo_quotes;
  v_quotes integer;
  v_version smallint;
  v_zone text;
  v_price numeric;
  v_currency text;
  v_minor integer;
  v_taxes boolean;
  v_minutes integer;
  v_mode text;
  v_times timestamptz[];
  v_time timestamptz;
  v_may_book boolean;
  v_validity integer;
  v_turnaround_value integer;
  v_turnaround_unit text;
  v_note text;
  v_settings public.booking_settings;
  v_valid_until timestamptz;
  v_quote_id uuid;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to send a proposal.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;
  if jsonb_typeof(p_terms) is distinct from 'object' then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Send the proposal as an object.', 'terms');
  end if;
  select k into v_key from jsonb_object_keys(p_terms) k where k <> all (c_keys) limit 1;
  if v_key is not null then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Unknown field.', v_key);
  end if;

  select r.request_id into v_request_id from public.panfilo_request_recipients r where r.id = p_recipient_id and r.business_id = v_business;
  if v_request_id is null then
    perform public.booking_refuse(404, 'panfilo_request_unavailable', 'No such request.');
  end if;
  select * into v_req from public.panfilo_requests req where req.id = v_request_id for update;
  select * into v_r from public.panfilo_request_recipients r where r.id = p_recipient_id for update;
  if v_req.status <> 'open' or v_r.status not in ('sent', 'seen', 'quoted', 'adjustment_requested') then
    perform public.booking_refuse(409, 'panfilo_request_closed', 'This request is closed.');
  end if;
  if public.panfilo_page_answers(v_business) is not true then
    perform public.booking_refuse(404, 'panfilo_request_unavailable', 'No such request.');
  end if;
  select count(*) into v_quotes from public.panfilo_quotes q where q.recipient_id = p_recipient_id;
  select * into v_active from public.panfilo_quotes q where q.recipient_id = p_recipient_id and q.status = 'active';
  -- Null when no further proposal may be sent; refused only after the terms are read, so that the
  -- proposal already made, sent again, is answered as such (below) rather than refused. An adjustment
  -- answered once ("kept", or left to expire) closes the one round: the record holds one answer, and
  -- the member was told it.
  v_version := case
    when v_quotes = 0 then 1
    when v_quotes = 1 and v_active.id is not null and v_r.status in ('quoted', 'adjustment_requested') and v_r.adj_answer is null then 2
  end;
  if public.has_pending_compliance() is true then
    perform public.booking_refuse(423, 'compliance_pending', 'Complete the pending compliance request first.');
  end if;
  if public.business_account_blocked(v_uid) is true then
    perform public.booking_refuse(403, 'account_blocked', 'This account cannot send proposals.');
  end if;
  perform public.community_rate_limit('panfilo.quote', 60, 3600);

  -- The terms, each typed and bounded.
  v_price := case when jsonb_typeof(p_terms -> 'price') = 'number' then (p_terms #>> '{price}')::numeric end;
  if v_price is null or v_price < 0 or v_price >= 1e10 or v_price <> round(v_price, 2) then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Enter a valid price.', 'price');
  end if;
  if jsonb_typeof(p_terms -> 'currency') not in ('string', 'null') then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Choose a currency.', 'currency');
  end if;
  v_currency := p_terms #>> '{currency}';
  if v_price > 0 then
    select c.minor_units into v_minor from public.financial_currencies c where c.code = v_currency and c.is_active;
    if v_minor is null then
      perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Choose a currency.', 'currency');
    end if;
    if v_price <> round(v_price, v_minor) then
      perform public.booking_refuse(422, 'panfilo_quote_invalid', 'This currency takes fewer decimals.', 'price');
    end if;
  else
    v_currency := null;
  end if;
  if jsonb_typeof(p_terms -> 'price_includes_taxes') is distinct from 'boolean' then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Say whether the price includes taxes.', 'price_includes_taxes');
  end if;
  v_taxes := (p_terms ->> 'price_includes_taxes')::boolean;
  v_minutes := case when jsonb_typeof(p_terms -> 'duration_minutes') = 'number' and (p_terms ->> 'duration_minutes') ~ '^[0-9]{2,3}$'
                    then (p_terms ->> 'duration_minutes')::integer end;
  if v_minutes is null or v_minutes not in (15, 30, 45, 60, 75, 90, 120, 150, 180, 240) then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Choose a session length.', 'duration_minutes');
  end if;
  v_mode := case when jsonb_typeof(p_terms -> 'mode') = 'string' then p_terms ->> 'mode' end;
  if v_mode is null or v_mode not in ('standard', 'video') then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Choose how the session takes place.', 'mode');
  end if;
  if (v_mode = 'video' and (v_req.mode_wanted = 'standard' or public.video_bookings_open(v_business) is distinct from true))
     or (v_mode = 'standard' and v_req.mode_wanted = 'video') then
    perform public.booking_refuse(422, 'booking_mode_invalid', 'The request does not take that mode.');
  end if;
  if jsonb_typeof(p_terms -> 'proposed_times') is distinct from 'array'
     or jsonb_array_length(p_terms -> 'proposed_times') not between 1 and 3
     or exists (select 1 from jsonb_array_elements(p_terms -> 'proposed_times') e where jsonb_typeof(e) <> 'string') then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Propose 1 to 3 times.', 'proposed_times');
  end if;
  begin
    select array_agg((e #>> '{}')::timestamptz order by o) into v_times
      from jsonb_array_elements(p_terms -> 'proposed_times') with ordinality as x(e, o);
  exception when invalid_datetime_format or datetime_field_overflow then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Propose 1 to 3 times.', 'proposed_times');
  end;
  if cardinality(v_times) <> (select count(distinct t) from unnest(v_times) t) then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Each time once.', 'proposed_times');
  end if;
  if jsonb_typeof(p_terms -> 'panfilo_may_book') is distinct from 'boolean' then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Say whether Panfilo.ai may book at once.', 'panfilo_may_book');
  end if;
  v_may_book := (p_terms ->> 'panfilo_may_book')::boolean;
  v_validity := case when jsonb_typeof(p_terms -> 'validity_hours') = 'number' and (p_terms ->> 'validity_hours') ~ '^[0-9]{2,3}$'
                     then (p_terms ->> 'validity_hours')::integer end;
  if v_validity is null or v_validity not in (24, 72, 168) then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'A proposal is valid 24 hours, 72 hours or 7 days.', 'validity_hours');
  end if;
  -- The turnaround is optional, for information: both halves or neither.
  if coalesce(jsonb_typeof(p_terms -> 'turnaround_value'), 'null') <> 'null' or coalesce(jsonb_typeof(p_terms -> 'turnaround_unit'), 'null') <> 'null' then
    v_turnaround_value := case when jsonb_typeof(p_terms -> 'turnaround_value') = 'number' and (p_terms ->> 'turnaround_value') ~ '^[0-9]{1,3}$'
                               then (p_terms ->> 'turnaround_value')::integer end;
    v_turnaround_unit := case when jsonb_typeof(p_terms -> 'turnaround_unit') = 'string' then p_terms ->> 'turnaround_unit' end;
    if v_turnaround_value is null or v_turnaround_value not between 1 and 365 then
      perform public.booking_refuse(422, 'panfilo_quote_invalid', 'The turnaround is 1 to 365 days, weeks or months.', 'turnaround_value');
    end if;
    if v_turnaround_unit is null or v_turnaround_unit not in ('days', 'weeks', 'months') then
      perform public.booking_refuse(422, 'panfilo_quote_invalid', 'The turnaround is 1 to 365 days, weeks or months.', 'turnaround_unit');
    end if;
  end if;
  if coalesce(jsonb_typeof(p_terms -> 'note'), 'null') not in ('string', 'null') then
    perform public.booking_refuse(422, 'panfilo_note_invalid', 'The note is text.', 'note');
  end if;
  v_note := nullif(btrim(coalesce(p_terms ->> 'note', '')), '');
  if v_note is not null and public.panfilo_text_ok(v_note, 1, 300) is not true then
    perform public.booking_refuse(422, 'panfilo_note_invalid', 'The note has a link, a contact or an invalid character.', 'note');
  end if;
  -- Said by the composer, never inferred: true only when it was opened on an adjustment.
  if coalesce(jsonb_typeof(p_terms -> 'answers_adjustment'), 'boolean') <> 'boolean' then
    perform public.booking_refuse(422, 'panfilo_quote_invalid', 'Say whether this answers an adjustment.', 'answers_adjustment');
  end if;

  -- The same terms sent again are the proposal already made: a double tap, a retry, a tab left open,
  -- of the first proposal or of the second, at any time. "The same" is what the specialist chose, the
  -- validity included, never the instant it gives (that moves with the clock). From a composer opened
  -- on an adjustment they are the answer "I keep my proposal" (panfilo_adjustment_keep, 20261030101000):
  -- never a silent no-op that leaves the member waiting. A retry that arrives after the member asked is
  -- still only a retry: the adjustment stays open for the specialist to read. Decided before the
  -- agenda: what stands is not proposed again, so its times are not read again either.
  if v_active.id is not null
     and (v_active.price, v_active.currency, v_active.price_includes_taxes, v_active.duration_minutes, v_active.mode, v_active.panfilo_may_book,
          v_active.validity_hours, v_active.turnaround_value, v_active.turnaround_unit, v_active.note)
         is not distinct from (v_price, v_currency, v_taxes, v_minutes, v_mode, v_may_book, v_validity, v_turnaround_value, v_turnaround_unit, v_note)
     and (select array_agg(t order by t) from unnest(v_active.proposed_times) t) = (select array_agg(t order by t) from unnest(v_times) t) then
    if v_r.status = 'adjustment_requested' and coalesce((p_terms ->> 'answers_adjustment')::boolean, false) then
      return public.panfilo_adjustment_keep(p_recipient_id);
    end if;
    -- Anything else is the proposal that stands; the item says how the round ended (an adjustment
    -- that lapsed reads 'expired'), and the composer says that, never "sent".
    return public.panfilo_inbox_item(p_recipient_id, false);
  end if;
  if v_version is null then
    -- Closed by the clock, not by an answer: the specialist hears which.
    if v_r.adj_answer = 'expired' then
      perform public.booking_refuse(409, 'panfilo_adjust_expired', 'The time to answer the adjustment has passed.');
    end if;
    perform public.booking_refuse(409, 'panfilo_already_answered', 'A proposal may be replaced once.');
  end if;

  -- The times, in the page's own agenda, under its lock: each a free slot for this length, with the
  -- notice and the horizon the page set (a slot too soon is simply not offered).
  perform pg_advisory_xact_lock(hashtextextended('booking:' || v_business::text, 0));
  v_settings := public.booking_settings_of(v_business);
  foreach v_time in array v_times loop
    if not exists (select 1 from public.panfilo_slot_candidates(v_business, v_minutes, v_time, v_time + interval '1 minute')) then
      perform public.booking_refuse(422, 'panfilo_times_invalid', 'A proposed time is not free in your agenda.');
    end if;
  end loop;
  v_valid_until := least(now() + make_interval(hours => v_validity),
                         (select min(t) from unnest(v_times) t) - make_interval(mins => v_settings.min_notice_minutes));
  if v_valid_until <= now() + interval '1 hour' then
    perform public.booking_refuse(422, 'panfilo_validity_invalid', 'The proposal would expire before the member can read it.');
  end if;
  select bp.timezone into v_zone from public.business_profiles bp where bp.id = v_business;

  if v_version = 2 then
    update public.panfilo_quotes set status = 'superseded' where id = v_active.id;
  end if;
  insert into public.panfilo_quotes (recipient_id, business_id, version, price, currency, price_includes_taxes, duration_minutes, mode,
                                     panfilo_may_book, proposed_times, time_zone, turnaround_value, turnaround_unit, note,
                                     validity_hours, valid_until)
  values (p_recipient_id, v_business, v_version, v_price, v_currency, v_taxes, v_minutes, v_mode,
          v_may_book, (select array_agg(t order by t) from unnest(v_times) t), v_zone, v_turnaround_value, v_turnaround_unit, v_note,
          v_validity, v_valid_until)
  returning id into v_quote_id;
  update public.panfilo_request_recipients
     set status = 'quoted', answered_at = now(),
         adj_answer = case when v_r.status = 'adjustment_requested' then 'revised' else adj_answer end
   where id = p_recipient_id;
  insert into public.panfilo_case_events (request_id, recipient_id, quote_id, actor_kind, actor_id, event, facts)
  values (v_req.id, p_recipient_id, v_quote_id, 'specialist', v_uid, case when v_version = 1 then 'quoted' else 'revised' end,
          jsonb_build_object('version', v_version, 'price', v_price, 'currency', v_currency, 'minutes', v_minutes, 'mode', v_mode, 'may_book', v_may_book));
  perform public.panfilo_notifications_write(array[case when v_version = 1 then 'panfilo_quote' else 'panfilo_quote_revised' end],
                                             array[v_req.id], array[p_recipient_id]);
  return public.panfilo_inbox_item(p_recipient_id, false);
end;
$$;
revoke all on function public.panfilo_quote_send(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.panfilo_quote_send(uuid, jsonb) to authenticated, service_role;

-- One tap: the specialist declines with a reason that stays in the database (the member reads only
-- that a specialist cannot take the request), optionally closing the door to this member. Never
-- gated by compliance or a ban; 300 an hour. A request already declined answers as it is. When no
-- specialist is left, the request expires and the member hears it.
create or replace function public.panfilo_recipient_decline(p_recipient_id uuid, p_reason text, p_block boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_request_id uuid;
  v_r public.panfilo_request_recipients;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to answer a request.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;
  if p_reason is null or p_reason not in ('not_my_area', 'no_availability', 'need_more_info', 'inappropriate', 'other') then
    perform public.booking_refuse(422, 'panfilo_decline_invalid', 'Choose a reason.');
  end if;
  select r.request_id into v_request_id from public.panfilo_request_recipients r where r.id = p_recipient_id and r.business_id = v_business;
  if v_request_id is null then
    perform public.booking_refuse(404, 'panfilo_request_unavailable', 'No such request.');
  end if;
  perform 1 from public.panfilo_requests req where req.id = v_request_id for update;
  select * into v_r from public.panfilo_request_recipients r where r.id = p_recipient_id for update;
  if v_r.status = 'declined' then
    return public.panfilo_inbox_item(p_recipient_id, false);
  end if;
  if v_r.status not in ('sent', 'seen', 'quoted', 'adjustment_requested') then
    perform public.booking_refuse(409, 'panfilo_request_closed', 'This request is closed.');
  end if;
  perform public.community_rate_limit('panfilo.decline', 300, 3600);

  update public.panfilo_request_recipients
     set status = 'declined', decline_reason = p_reason, answered_at = now(), closed_at = now()
   where id = p_recipient_id;
  update public.panfilo_quotes set status = 'withdrawn' where recipient_id = p_recipient_id and status = 'active';
  if coalesce(p_block, false) then
    insert into public.panfilo_member_blocks (business_id, member_id) values (v_business, v_r.member_id) on conflict do nothing;
  end if;
  insert into public.panfilo_case_events (request_id, recipient_id, actor_kind, actor_id, event, facts)
  values (v_request_id, p_recipient_id, 'specialist', v_uid, 'declined', jsonb_build_object('reason', p_reason, 'block', coalesce(p_block, false)));
  perform public.panfilo_notifications_write(array['panfilo_recipient_declined'], array[v_request_id], array[p_recipient_id]);
  if not exists (select 1 from public.panfilo_request_recipients r
                  where r.request_id = v_request_id and r.status in ('sent', 'seen', 'quoted', 'adjustment_requested')) then
    perform public.panfilo_request_close(v_request_id, 'expired', 'system', null);
  end if;
  return public.panfilo_inbox_item(p_recipient_id, false);
end;
$$;
revoke all on function public.panfilo_recipient_decline(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.panfilo_recipient_decline(uuid, text, boolean) to authenticated, service_role;

-- After switching the mode off, the specialist may decline every request still open, at once
-- (the Hub offers it; otherwise they stay answerable until they expire). Never gated; 10 an hour.
-- Answers how many were declined.
create or replace function public.panfilo_recipients_decline_open()
returns integer
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_requests uuid[];
  v_recipients uuid[];
  v_id uuid;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to answer your requests.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;
  perform public.community_rate_limit('panfilo.decline_open', 10, 3600);

  select array_agg(x.id order by x.id) into v_requests
    from (select req.id from public.panfilo_requests req
           where req.id in (select r.request_id from public.panfilo_request_recipients r
                             where r.business_id = v_business and r.status in ('sent', 'seen', 'quoted', 'adjustment_requested'))
           order by req.id
             for update) x;
  v_requests := coalesce(v_requests, '{}'::uuid[]);
  with live as (
    select r.id from public.panfilo_request_recipients r
     where r.business_id = v_business and r.status in ('sent', 'seen', 'quoted', 'adjustment_requested')
     order by r.id
       for update
  ), declined as (
    update public.panfilo_request_recipients r
       set status = 'declined', decline_reason = 'mode_off', answered_at = now(), closed_at = now()
      from live
     where r.id = live.id
    returning r.id, r.request_id
  ), quotes as (
    update public.panfilo_quotes q set status = 'withdrawn'
      from declined where q.recipient_id = declined.id and q.status = 'active'
    returning 1
  ), trail as (
    insert into public.panfilo_case_events (request_id, recipient_id, actor_kind, actor_id, event, facts)
    select declined.request_id, declined.id, 'specialist', v_uid, 'declined', jsonb_build_object('reason', 'mode_off', 'block', false) from declined
    returning recipient_id
  )
  select array_agg(recipient_id) into v_recipients from trail;
  v_recipients := coalesce(v_recipients, '{}'::uuid[]);
  if cardinality(v_recipients) > 0 then
    perform public.panfilo_notifications_write(
      array_fill('panfilo_recipient_declined'::text, array[cardinality(v_recipients)]),
      (select array_agg(r.request_id) from public.panfilo_request_recipients r where r.id = any (v_recipients)),
      (select array_agg(r.id) from public.panfilo_request_recipients r where r.id = any (v_recipients)));
  end if;
  foreach v_id in array v_requests loop
    if not exists (select 1 from public.panfilo_request_recipients r
                    where r.request_id = v_id and r.status in ('sent', 'seen', 'quoted', 'adjustment_requested')) then
      perform public.panfilo_request_close(v_id, 'expired', 'system', null);
    end if;
  end loop;
  return cardinality(v_recipients);
end;
$$;
revoke all on function public.panfilo_recipients_decline_open() from public, anon, authenticated;
grant execute on function public.panfilo_recipients_decline_open() to authenticated, service_role;

-- A specialist reports a request to the staff's queue: a reason from the closed list (no free text
-- reaches the staff from here), once per request. The member's id reaches only the row the staff read.
create or replace function public.panfilo_request_report(p_recipient_id uuid, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  c_reasons constant text[] := array['fake_info', 'fraud', 'suspicious_job', 'suspicious_accommodation', 'fake_profile',
                                     'offensive_content', 'spam', 'personal_info', 'illegal_activity'];
  v_uid uuid := auth.uid();
  v_business uuid;
  v_r record;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to report a request.');
  end if;
  v_business := public.hub_owned_business_id();
  if v_business is null then
    perform public.booking_refuse(404, 'business_required', 'Create your professional page first.');
  end if;
  if p_reason is null or p_reason <> all (c_reasons) then
    perform public.booking_refuse(422, 'panfilo_report_invalid', 'Choose a reason.');
  end if;
  select r.request_id, r.member_id into v_r from public.panfilo_request_recipients r where r.id = p_recipient_id and r.business_id = v_business;
  if v_r.request_id is null then
    perform public.booking_refuse(404, 'panfilo_request_unavailable', 'No such request.');
  end if;
  perform public.community_rate_limit('panfilo.report', 20, 86400);
  insert into public.reports (reporter_id, reported_user_id, reason, status, panfilo_request_id)
  values (v_uid, v_r.member_id, p_reason, 'pending', v_r.request_id)
  on conflict (reporter_id, panfilo_request_id) where panfilo_request_id is not null do nothing;
  insert into public.panfilo_case_events (request_id, recipient_id, actor_kind, actor_id, event, facts)
  values (v_r.request_id, p_recipient_id, 'specialist', v_uid, 'reported', jsonb_build_object('reason', p_reason));
end;
$$;
revoke all on function public.panfilo_request_report(uuid, text) from public, anon, authenticated;
grant execute on function public.panfilo_request_report(uuid, text) to authenticated, service_role;

-- ── 11. Housekeeping, on DB_JOBS right after booking_housekeeping ──────────────────────────────
-- Each step one bounded statement (500 rows, FOR UPDATE SKIP LOCKED, requests before recipients, so
-- it never waits on a member or a specialist mid-action): the deadlines, the proposals' validity,
-- the requests' life, the 12-hour reminder, the pages and members that can no longer take part,
-- and retention — the text goes 30 days after closing (90 days after a booked consultation ended),
-- a request that never led to a booking goes at 180 days; the trail stays.
create or replace function public.panfilo_housekeeping()
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_recipients_expired integer;
  v_adjustments_expired integer;
  v_quotes_expired integer;
  v_requests_closed integer := 0;
  v_reminders integer;
  v_declined integer;
  v_withdrawn integer := 0;
  v_redacted integer;
  v_deleted integer;
  v_id uuid;
  v_recipients uuid[];
begin
  -- 1. Unanswered past the deadline.
  with picked as (
    select r.id, r.request_id from public.panfilo_request_recipients r
     where r.status in ('sent', 'seen') and r.answer_due_at < now()
     order by r.answer_due_at
     limit 500
       for update skip locked
  ), expired as (
    update public.panfilo_request_recipients r set status = 'expired', closed_at = now()
      from picked where r.id = picked.id
    returning r.id, r.request_id
  )
  insert into public.panfilo_case_events (request_id, recipient_id, actor_kind, event)
  select expired.request_id, expired.id, 'system', 'expired' from expired;
  get diagnostics v_recipients_expired = row_count;

  -- 2. An adjustment unanswered past its deadline: the proposal stands as it was, until its own validity.
  with picked as (
    select r.id, r.request_id from public.panfilo_request_recipients r
     where r.status = 'adjustment_requested' and r.answer_due_at < now()
     order by r.answer_due_at
     limit 500
       for update skip locked
  ), kept as (
    update public.panfilo_request_recipients r set status = 'quoted', adj_answer = 'expired'
      from picked where r.id = picked.id
    returning r.id, r.request_id
  )
  insert into public.panfilo_case_events (request_id, recipient_id, actor_kind, event, facts)
  select kept.request_id, kept.id, 'system', 'expired', jsonb_build_object('adjustment', true) from kept;
  get diagnostics v_adjustments_expired = row_count;

  -- 3. Proposals past their validity: the recipient is locked (never the proposal alone), the
  --    proposal and the recipient expire, the member hears it.
  with picked as (
    select r.id, r.request_id, q.id as quote_id from public.panfilo_request_recipients r
      join public.panfilo_quotes q on q.recipient_id = r.id and q.status = 'active'
     where r.status in ('quoted', 'adjustment_requested') and q.valid_until < now()
     order by q.valid_until
     limit 500
       for update of r skip locked
  ), quotes as (
    update public.panfilo_quotes q set status = 'expired'
      from picked where q.id = picked.quote_id
    returning q.id
  ), expired as (
    update public.panfilo_request_recipients r set status = 'expired', closed_at = now()
      from picked where r.id = picked.id
    returning r.id, r.request_id
  ), trail as (
    insert into public.panfilo_case_events (request_id, recipient_id, quote_id, actor_kind, event)
    select picked.request_id, picked.id, picked.quote_id, 'system', 'expired' from picked
    returning recipient_id
  )
  select array_agg(recipient_id) into v_recipients from trail;
  v_recipients := coalesce(v_recipients, '{}'::uuid[]);
  v_quotes_expired := cardinality(v_recipients);
  if v_quotes_expired > 0 then
    perform public.panfilo_notifications_write(
      array_fill('panfilo_quote_expired'::text, array[v_quotes_expired]),
      (select array_agg(r.request_id) from public.panfilo_request_recipients r where r.id = any (v_recipients)),
      (select array_agg(r.id) from public.panfilo_request_recipients r where r.id = any (v_recipients)));
  end if;

  -- 4. A page that can no longer answer (no longer verified, no longer taking bookings) is declined
  --    for it, with no reason recorded, and the member hears the neutral notice; a member who was
  --    blocked loses their open requests.
  with picked as (
    select r.id, r.request_id from public.panfilo_request_recipients r
     where r.status in ('sent', 'seen', 'quoted', 'adjustment_requested')
       and public.panfilo_page_answers(r.business_id) is not true
     order by r.created_at
     limit 500
       for update skip locked
  ), declined as (
    update public.panfilo_request_recipients r set status = 'declined', answered_at = now(), closed_at = now()
      from picked where r.id = picked.id
    returning r.id, r.request_id
  ), quotes as (
    update public.panfilo_quotes q set status = 'withdrawn'
      from declined where q.recipient_id = declined.id and q.status = 'active'
    returning 1
  ), trail as (
    insert into public.panfilo_case_events (request_id, recipient_id, actor_kind, event, facts)
    select declined.request_id, declined.id, 'system', 'declined', jsonb_build_object('page_closed', true) from declined
    returning recipient_id
  )
  select array_agg(recipient_id) into v_recipients from trail;
  v_recipients := coalesce(v_recipients, '{}'::uuid[]);
  v_declined := cardinality(v_recipients);
  if v_declined > 0 then
    perform public.panfilo_notifications_write(
      array_fill('panfilo_recipient_declined'::text, array[v_declined]),
      (select array_agg(r.request_id) from public.panfilo_request_recipients r where r.id = any (v_recipients)),
      (select array_agg(r.id) from public.panfilo_request_recipients r where r.id = any (v_recipients)));
  end if;
  for v_id in
    select req.id from public.panfilo_requests req
     where req.status = 'open' and public.business_account_blocked(req.member_id)
     order by req.created_at
     limit 500
       for update skip locked
  loop
    perform public.panfilo_request_close(v_id, 'withdrawn', 'system', null);
    v_withdrawn := v_withdrawn + 1;
  end loop;

  -- 5. Requests with nobody left to answer, or past their 14 days.
  for v_id in
    select req.id from public.panfilo_requests req
     where req.status = 'open'
       and (req.expires_at < now()
            or not exists (select 1 from public.panfilo_request_recipients r
                            where r.request_id = req.id and r.status in ('sent', 'seen', 'quoted', 'adjustment_requested')))
     order by req.created_at
     limit 500
       for update skip locked
  loop
    perform public.panfilo_request_close(v_id, 'expired', 'system', null);
    v_requests_closed := v_requests_closed + 1;
  end loop;

  -- 6. The reminder, 12 hours before the deadline, once (the dedupe key).
  select array_agg(r.id) into v_recipients
    from (select r.id from public.panfilo_request_recipients r
           where r.status in ('sent', 'seen') and r.answer_due_at between now() and now() + interval '12 hours'
           order by r.answer_due_at
           limit 500) r;
  v_recipients := coalesce(v_recipients, '{}'::uuid[]);
  v_reminders := case when cardinality(v_recipients) = 0 then 0 else public.panfilo_notifications_write(
    array_fill('panfilo_request_reminder'::text, array[cardinality(v_recipients)]),
    (select array_agg(r.request_id) from public.panfilo_request_recipients r where r.id = any (v_recipients)),
    (select array_agg(r.id) from public.panfilo_request_recipients r where r.id = any (v_recipients))) end;

  -- 7. Retention. A request that never led to a booking goes after 180 days; the text of a closed
  --    one goes after 30 days; the text of a booked one goes 90 days after the consultation ended
  --    (or when the booking is gone). The deletion runs first, so a row is touched once.
  with picked as (
    select req.id from public.panfilo_requests req
     where req.status not in ('open', 'booked') and req.closed_at < now() - interval '180 days'
       and not exists (select 1 from public.panfilo_request_recipients r join public.panfilo_quotes q on q.recipient_id = r.id
                        where r.request_id = req.id and q.status = 'accepted')
     order by req.closed_at
     limit 500
       for update skip locked
  ), gone as (
    delete from public.panfilo_requests p using picked where p.id = picked.id
    returning p.id
  )
  insert into public.panfilo_case_events (request_id, actor_kind, event, facts)
  select gone.id, 'system', 'erased', jsonb_build_object('retention', true) from gone;
  get diagnostics v_deleted = row_count;

  with picked as (
    select req.id from public.panfilo_requests req
     where req.redacted_at is null
       and ((req.status <> 'open' and req.status <> 'booked' and req.closed_at < now() - interval '30 days')
            or (req.status = 'booked'
                and not exists (select 1 from public.panfilo_request_recipients r
                                  join public.panfilo_quotes q on q.recipient_id = r.id and q.status = 'accepted'
                                  join public.bookings b on b.id = q.booking_id
                                 where r.request_id = req.id and b.ends_at >= now() - interval '90 days')))
     order by req.closed_at
     limit 500
       for update skip locked
  ), redacted as (
    update public.panfilo_requests p
       set brief = null, title = null, redacted_at = now()
      from picked where p.id = picked.id
    returning p.id
  )
  insert into public.panfilo_case_events (request_id, actor_kind, event)
  select redacted.id, 'system', 'redacted' from redacted;
  get diagnostics v_redacted = row_count;

  return jsonb_build_object(
    'recipients_expired', v_recipients_expired, 'adjustments_expired', v_adjustments_expired, 'quotes_expired', v_quotes_expired,
    'requests_closed', v_requests_closed, 'reminders', v_reminders, 'declined', v_declined, 'withdrawn', v_withdrawn,
    'redacted', v_redacted, 'deleted', v_deleted);
end;
$$;
revoke all on function public.panfilo_housekeeping() from public, anon, authenticated;
grant execute on function public.panfilo_housekeeping() to service_role;

-- ── 12. What this migration promises, checked where it ran ─────────────────────────────────────
do $check$
declare
  v_bad text;
begin
  -- The five tables: row security on, no policy, nothing for any client role.
  select string_agg(t.name, ', ') into v_bad
    from unnest(array['panfilo_requests', 'panfilo_request_recipients', 'panfilo_quotes', 'panfilo_case_events', 'panfilo_member_blocks']) as t(name)
    left join pg_class c on c.oid = to_regclass('public.' || t.name)
   where c.oid is null
      or not c.relrowsecurity
      or exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.name)
      or has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate, references, trigger')
      or has_table_privilege('authenticated', c.oid, 'select, insert, update, delete, truncate, references, trigger');
  if v_bad is not null then
    raise exception 'Modo Panfilo.ai tables are open to clients: %', v_bad;
  end if;

  -- The report link exists, with its foreign key.
  if not exists (select 1 from pg_constraint c where c.conname = 'reports_panfilo_request_id_fkey' and c.conrelid = 'public.reports'::regclass) then
    raise exception 'reports.panfilo_request_id has no foreign key';
  end if;

  -- The functions: definer, a pinned search_path, and exactly these callers.
  select string_agg(f.sig, ', ') into v_bad
    from (values
      ('public.panfilo_case_candidates(uuid[], text)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_request_create(jsonb)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_requests_mine(uuid, integer)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_request_withdraw(uuid)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_requests_export_mine()', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_requests_erase_mine()', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_inbox(text, integer, text)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_request_open(uuid)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_slots(integer, timestamptz, timestamptz)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_quote_send(uuid, jsonb)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_recipient_decline(uuid, text, boolean)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_recipients_decline_open()', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_request_report(uuid, text)', array['authenticated', 'postgres', 'service_role']),
      ('public.panfilo_text_ok(text, integer, integer)', array['postgres', 'service_role']),
      ('public.panfilo_page_answers(uuid)', array['postgres', 'service_role']),
      ('public.panfilo_specialist_eligible(uuid, uuid, text)', array['postgres', 'service_role']),
      ('public.panfilo_slot_candidates(uuid, integer, timestamptz, timestamptz, timestamptz)', array['postgres', 'service_role']),
      ('public.panfilo_request_close(uuid, text, text, uuid)', array['postgres', 'service_role']),
      ('public.panfilo_notifications_write(text[], uuid[], uuid[])', array['postgres', 'service_role']),
      ('public.panfilo_requests_of(uuid, uuid, integer, boolean)', array['postgres', 'service_role']),
      ('public.panfilo_inbox_item(uuid, boolean)', array['postgres', 'service_role']),
      ('public.panfilo_housekeeping()', array['postgres', 'service_role']),
      ('public.panfilo_requests_enforce_transition()', array['postgres', 'service_role']),
      ('public.panfilo_recipients_enforce_transition()', array['postgres', 'service_role']),
      ('public.panfilo_quotes_enforce_transition()', array['postgres', 'service_role']),
      ('public.panfilo_mode_open_queue(timestamptz)', array['postgres'])
    ) as f(sig, callers)
    left join pg_proc p on p.oid = to_regprocedure(f.sig)
   where p.oid is null
      or not p.prosecdef
      or not exists (select 1 from unnest(coalesce(p.proconfig, '{}'::text[])) c where c like 'search_path=pg_catalog%')
      or (select array_agg(distinct coalesce(r.rolname::text, 'public') order by coalesce(r.rolname::text, 'public'))
            from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            left join pg_roles r on r.oid = a.grantee
           where a.privilege_type = 'EXECUTE') is distinct from f.callers;
  if v_bad is not null then
    raise exception 'Modo Panfilo.ai functions with the wrong security or callers: %', v_bad;
  end if;
end
$check$;

notify pgrst, 'reload schema';
