-- Service booking payments (extends AI-credits payment architecture).
--
-- Does NOT change credit_pack / ai_plan / Ads / Business fulfilment.
-- Adds purpose service_booking, booking statuses for the payment hold, manual
-- approval queue, presence pings, and admin completion / 95% refund flags.
--
-- UI "Confirmados" = bookings.status 'approved' (unchanged label mapping).

-- ---------------------------------------------------------------------------
-- 1. Bookings: statuses + payment / completion columns
-- ---------------------------------------------------------------------------
alter table public.bookings drop constraint if exists bookings_status_known;
alter table public.bookings
  add constraint bookings_status_known
  check (status in (
    'pending', 'pending_payment', 'pending_approval',
    'approved', 'rejected', 'cancelled', 'completed', 'not_completed'
  ));

alter table public.bookings
  add column if not exists payment_method text
    check (payment_method is null or payment_method in ('card', 'bank', 'crypto')),
  add column if not exists payment_expires_at timestamptz,
  add column if not exists payment_reference text,
  add column if not exists checkout_id uuid references public.payment_checkouts(id) on delete set null,
  add column if not exists not_completed_reason text
    check (not_completed_reason is null or not_completed_reason in (
      'expired', 'admin_refused', 'specialist_no_show', 'customer_cancelled', 'other'
    )),
  add column if not exists completion_confirmed_at timestamptz,
  add column if not exists completion_due_at timestamptz,
  add column if not exists refund_95_status text not null default 'none'
    check (refund_95_status in ('none', 'pending', 'processed')),
  add column if not exists refund_95_processed_at timestamptz,
  add column if not exists refund_95_processed_by uuid references public.profiles(id) on delete set null;

create unique index if not exists bookings_payment_reference_uidx
  on public.bookings (payment_reference)
  where payment_reference is not null;

-- Slot hold: payment holds block the agenda like confirmed bookings.
alter table public.bookings drop constraint if exists bookings_no_overlap;
alter table public.bookings
  add constraint bookings_no_overlap
  exclude using gist (
    business_id with =,
    tstzrange(starts_at, busy_until, '[)') with &&
  )
  where (status in ('pending', 'pending_payment', 'pending_approval', 'approved'));

drop index if exists public.bookings_one_confirmed_per_slot;
create unique index bookings_one_confirmed_per_slot
  on public.bookings (service_id, booking_date, booking_time)
  where status in ('pending_payment', 'pending_approval', 'approved', 'completed')
    and service_id is not null;

drop index if exists public.bookings_one_open_request_per_customer;
create unique index bookings_one_open_request_per_customer
  on public.bookings (user_id, service_id, booking_date, booking_time)
  where status in ('pending', 'pending_payment', 'pending_approval')
    and service_id is not null;

-- Transitions: payment + completion paths.
create or replace function public.bookings_enforce_transition()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if (new.id, new.user_id, new.business_id, new.created_at, new.mode, new.price, new.currency,
      new.duration_minutes, new.customer_time_zone)
     is distinct from
     (old.id, old.user_id, old.business_id, old.created_at, old.mode, old.price, old.currency,
      old.duration_minutes, old.customer_time_zone) then
    perform public.booking_refuse(409, 'booking_state_invalid', 'A booking''s parties and terms never change.');
  end if;

  if new.service_id is distinct from old.service_id and pg_trigger_depth() <= 1 then
    perform public.booking_refuse(409, 'booking_state_invalid', 'A booking''s service never changes.');
  end if;

  if (new.starts_at, new.ends_at, new.busy_until, new.time_zone, new.zone_assumed)
     is distinct from (old.starts_at, old.ends_at, old.busy_until, old.time_zone, old.zone_assumed)
     and (old.zone_assumed and not new.zone_assumed
          and new.ends_at - new.starts_at = old.ends_at - old.starts_at
          and new.busy_until - new.ends_at = old.busy_until - old.ends_at) is distinct from true then
    perform public.booking_refuse(409, 'booking_state_invalid', 'A booking''s time moves only when its assumed zone is re-anchored.');
  end if;

  if new.status is distinct from old.status
     and ((old.status = 'pending' and new.status in ('approved', 'rejected', 'cancelled', 'pending_payment'))
          -- Auto-confirm create can land as approved before the payment hold rewrites it.
          or (old.status = 'approved' and new.status = 'pending_payment')
          or (old.status = 'pending_payment' and new.status in ('pending_approval', 'approved', 'not_completed', 'cancelled'))
          or (old.status = 'pending_approval' and new.status in ('approved', 'not_completed', 'cancelled'))
          or (old.status = 'approved' and new.status in ('cancelled', 'completed', 'not_completed')))
        is distinct from true then
    perform public.booking_refuse(409, 'booking_state_invalid', 'That status change is not allowed.');
  end if;

  if (new.decided_at, new.decision_reason) is distinct from (old.decided_at, old.decision_reason)
     and ((old.status = 'pending' and new.status in ('approved', 'rejected'))
          or (old.status in ('pending_payment', 'pending_approval') and new.status = 'approved')
          or (old.status = 'pending_approval' and new.status = 'not_completed')
          -- Clearing the auto-approve stamp when entering the payment hold.
          or (old.status = 'approved' and new.status = 'pending_payment' and new.decided_at is null))
        is distinct from true then
    perform public.booking_refuse(409, 'booking_state_invalid', 'A decision is recorded only by the decision itself.');
  end if;

  if (new.cancelled_by, new.cancel_reason, new.cancelled_at) is distinct from (old.cancelled_by, old.cancel_reason, old.cancelled_at)
     and (new.status = 'cancelled' and old.status in ('pending', 'pending_payment', 'pending_approval', 'approved')) is distinct from true then
    perform public.booking_refuse(409, 'booking_state_invalid', 'A cancellation is recorded only by the cancellation itself.');
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Manual payment requests (mirrors ai_credit_purchase_requests)
-- ---------------------------------------------------------------------------
create table if not exists public.service_booking_payment_requests (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  business_id uuid not null references public.business_profiles(id) on delete cascade,
  amount_cents integer not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  method text not null check (method in ('bank', 'crypto')),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled', 'superseded')),
  reference text,
  proof_note text check (proof_note is null or char_length(proof_note) <= 500),
  crypto_hash text check (crypto_hash is null or char_length(crypto_hash) <= 200),
  note text check (note is null or char_length(note) <= 500),
  handled_by uuid references public.profiles(id) on delete set null,
  handled_at timestamptz,
  handled_note text check (handled_note is null or char_length(handled_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists service_booking_payment_requests_open_uidx
  on public.service_booking_payment_requests (booking_id)
  where status = 'pending';

create unique index if not exists service_booking_payment_requests_reference_uidx
  on public.service_booking_payment_requests (reference)
  where reference is not null;

create index if not exists service_booking_payment_requests_pending_idx
  on public.service_booking_payment_requests (created_at desc)
  where status = 'pending';

alter table public.service_booking_payment_requests enable row level security;

-- Member reads own; staff via SECURITY DEFINER RPCs only for writes.
drop policy if exists service_booking_payment_requests_select_own on public.service_booking_payment_requests;
create policy service_booking_payment_requests_select_own
  on public.service_booking_payment_requests for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

revoke all on public.service_booking_payment_requests from public, anon;
grant select on public.service_booking_payment_requests to authenticated;
grant all on public.service_booking_payment_requests to service_role;

-- ---------------------------------------------------------------------------
-- 3. Presence pings (specialist heartbeat during the scheduled window)
-- ---------------------------------------------------------------------------
create table if not exists public.mentoring_presence_pings (
  id bigserial primary key,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  session_id uuid references public.mentoring_sessions(id) on delete set null,
  mentor_id uuid not null references public.profiles(id) on delete cascade,
  pinged_at timestamptz not null default now()
);

create index if not exists mentoring_presence_pings_booking_time_idx
  on public.mentoring_presence_pings (booking_id, pinged_at);

alter table public.mentoring_presence_pings enable row level security;
revoke all on public.mentoring_presence_pings from public, anon, authenticated;
grant all on public.mentoring_presence_pings to service_role;

-- ---------------------------------------------------------------------------
-- 4. payment_checkouts purpose + HS transfer prefix
-- ---------------------------------------------------------------------------
alter table public.payment_checkouts drop constraint if exists payment_checkouts_purpose_check;
alter table public.payment_checkouts
  add constraint payment_checkouts_purpose_check
  check (purpose in (
    'credit_pack', 'ai_plan', 'ad_deposit', 'business_plan', 'business_credits', 'service_booking'
  ));

-- transfer_evidence / payment_references purpose letters: add HS
do $hs$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'transfer_evidence' and column_name = 'purpose'
  ) then
    begin
      alter table public.transfer_evidence drop constraint if exists transfer_evidence_purpose_check;
    exception when undefined_object then null;
    end;
    -- Recreate loosely: purpose is the letter prefix used by transfer_reference_new.
    alter table public.transfer_evidence
      drop constraint if exists transfer_evidence_purpose_check;
    alter table public.transfer_evidence
      add constraint transfer_evidence_purpose_check
      check (purpose in ('HP', 'HK', 'HT', 'HA', 'HB', 'HC', 'HS'));
  end if;

  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'payment_references' and column_name = 'purpose'
  ) then
    begin
      alter table public.payment_references drop constraint if exists payment_references_purpose_check;
    exception when undefined_object then null;
    end;
    alter table public.payment_references
      drop constraint if exists payment_references_purpose_check;
    alter table public.payment_references
      add constraint payment_references_purpose_check
      check (purpose in ('HP', 'HK', 'HT', 'HA', 'HB', 'HC', 'HS'));
  end if;
end
$hs$;

-- ---------------------------------------------------------------------------
-- 5. Fulfill card payment → booking approved
-- ---------------------------------------------------------------------------
create or replace function public.payment_fulfill_service_booking(c public.payment_checkouts)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_booking public.bookings%rowtype;
begin
  if c.purpose is distinct from 'service_booking' then
    raise exception 'payment_fulfill_service_booking: wrong purpose %', c.purpose;
  end if;
  select * into v_booking from public.bookings b where b.id = c.reference_id for update;
  if not found then
    raise exception 'payment_fulfill_service_booking: booking gone';
  end if;
  if v_booking.user_id is distinct from c.user_id then
    raise exception 'payment_fulfill_service_booking: owner mismatch';
  end if;
  if v_booking.status = 'approved' and v_booking.checkout_id = c.id then
    return; -- idempotent
  end if;
  if v_booking.status not in ('pending_payment', 'pending_approval') then
    raise exception 'payment_fulfill_service_booking: booking status %', v_booking.status;
  end if;

  update public.service_booking_payment_requests
     set status = 'superseded', handled_at = now(), handled_note = 'card:' || c.id::text, updated_at = now()
   where booking_id = v_booking.id and status = 'pending';

  update public.bookings
     set status = 'approved',
         payment_method = 'card',
         checkout_id = c.id,
         payment_expires_at = null,
         decided_at = now(),
         decision_reason = null,
         completion_due_at = null,
         updated_at = now()
   where id = v_booking.id;

  perform public.fin_audit('service_booking_card', 'booking', v_booking.id,
    jsonb_build_object('checkout_id', c.id, 'amount_minor', c.amount_minor, 'currency', c.currency));
end;
$$;
revoke all on function public.payment_fulfill_service_booking(public.payment_checkouts) from public, anon, authenticated;
grant execute on function public.payment_fulfill_service_booking(public.payment_checkouts) to service_role;

-- Patch payment_apply_session: insert service_booking branch before the unknown-purpose else.
do $patch$
declare
  v_def text;
  v_sig regprocedure := 'public.payment_apply_session(text,text,text,bigint,text,boolean,text,text,text,timestamptz,timestamptz,boolean)'::regprocedure;
  v_needle text := 'else   -- 170300: a purpose this function does not know is a bug, never an Ads deposit';
  v_insert text := $i$
    elsif c.purpose = 'service_booking' then
      if c.user_id is null or not exists (select 1 from public.profiles p where p.id = c.user_id) then
        v_review := 'user_gone'; exit judge;
      end if;
      if not exists (
        select 1 from public.bookings b
         where b.id = c.reference_id and b.user_id = c.user_id
           and b.status in ('pending_payment', 'pending_approval', 'approved')
      ) then
        v_review := 'item_gone'; exit judge;
      end if;
      perform public.payment_fulfill_service_booking(c);

    else   -- 170300: a purpose this function does not know is a bug, never an Ads deposit
$i$;
  v_review_needle text := $$elsif c.purpose in ('credit_pack', 'business_plan', 'business_credits') then
    null;   -- nothing was delivered and nothing bills again$$;
  v_review_insert text := $$elsif c.purpose in ('credit_pack', 'business_plan', 'business_credits', 'service_booking') then
    null;   -- nothing was delivered and nothing bills again$$;
begin
  if v_sig is null then
    raise exception 'payment_apply_session not found';
  end if;
  v_def := pg_get_functiondef(v_sig);
  if position('service_booking' in v_def) > 0 and position('payment_fulfill_service_booking' in v_def) > 0 then
    raise notice 'payment_apply_session already knows service_booking';
    return;
  end if;
  if position(v_needle in v_def) = 0 then
    raise exception 'payment_apply_session: fulfillment else-needle missing; refuse to patch';
  end if;
  v_def := replace(v_def, v_needle, v_insert);
  if position(v_review_needle in v_def) > 0 then
    v_def := replace(v_def, v_review_needle, v_review_insert);
  end if;
  execute v_def;
end
$patch$;

-- ---------------------------------------------------------------------------
-- 6. Member: hold slot for payment + choose manual method
-- ---------------------------------------------------------------------------
create or replace function public.booking_hold_for_payment(
  p_service_id uuid,
  p_starts_at timestamptz,
  p_mode text,
  p_note text default null,
  p_customer_time_zone text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_id uuid;
  v_price numeric;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to book.');
  end if;

  -- Reuse booking_create for validation + insert as pending/approved first…
  v_item := public.booking_create(p_service_id, p_starts_at, p_mode, p_note, p_customer_time_zone);
  v_id := (v_item ->> 'id')::uuid;
  select b.price into v_price from public.bookings b where b.id = v_id;

  -- Free (or already approved auto) bookings skip the payment hold.
  if coalesce(v_price, 0) <= 0 then
    return v_item;
  end if;

  update public.bookings
     set status = case when status = 'approved' then 'pending_payment' else 'pending_payment' end,
         payment_expires_at = now() + interval '2 hours',
         decided_at = null,
         updated_at = now()
   where id = v_id
     and user_id = v_uid
     and status in ('pending', 'approved', 'pending_payment')
  returning id into v_id;

  if v_id is null then
    perform public.booking_refuse(409, 'booking_state_invalid', 'This booking cannot enter payment.');
  end if;

  return (select i.item from public.booking_items(array[v_id], v_uid) i);
end;
$$;
revoke all on function public.booking_hold_for_payment(uuid, timestamptz, text, text, text) from public, anon;
grant execute on function public.booking_hold_for_payment(uuid, timestamptz, text, text, text) to authenticated, service_role;

create or replace function public.booking_request_manual_payment(
  p_booking_id uuid,
  p_method text,
  p_proof_note text default null,
  p_crypto_hash text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_b public.bookings%rowtype;
  v_req_id uuid;
  v_ref text;
  v_amount integer;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in to pay.');
  end if;
  if p_method is null or p_method not in ('bank', 'crypto') then
    perform public.booking_refuse(422, 'booking_state_invalid', 'Choose bank or crypto.');
  end if;

  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found or v_b.user_id is distinct from v_uid then
    perform public.booking_refuse(404, 'booking_unavailable', 'Booking not found.');
  end if;
  if v_b.status is distinct from 'pending_payment' then
    perform public.booking_refuse(409, 'booking_state_invalid', 'This booking is not awaiting payment.');
  end if;
  if v_b.payment_expires_at is not null and v_b.payment_expires_at <= now() then
    update public.bookings
       set status = 'not_completed', not_completed_reason = 'expired',
           cancelled_by = 'system', cancelled_at = now(), cancel_reason = 'payment_expired',
           payment_expires_at = null, updated_at = now()
     where id = v_b.id;
    perform public.booking_refuse(409, 'booking_expired', 'The payment hold expired.');
  end if;

  v_amount := round(coalesce(v_b.price, 0) * 100)::integer;
  if v_amount <= 0 then
    perform public.booking_refuse(422, 'booking_state_invalid', 'Nothing to pay.');
  end if;

  -- Reference: HS-… via transfer_reference_new when available; else a stable local code.
  begin
    v_ref := public.transfer_reference_new('HS', 'service_booking_payment_requests', v_uid);
  exception when others then
    v_ref := 'HS-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  end;

  insert into public.service_booking_payment_requests (
    booking_id, user_id, business_id, amount_cents, currency, method, status, reference, proof_note, crypto_hash
  ) values (
    v_b.id, v_uid, v_b.business_id, v_amount, lower(coalesce(v_b.currency, 'usd')),
    p_method, 'pending', v_ref, nullif(btrim(coalesce(p_proof_note, '')), ''),
    nullif(btrim(coalesce(p_crypto_hash, '')), '')
  )
  on conflict do nothing
  returning id into v_req_id;

  if v_req_id is null then
    select id, reference into v_req_id, v_ref
      from public.service_booking_payment_requests
     where booking_id = v_b.id and status = 'pending'
     limit 1;
  end if;

  update public.bookings
     set status = 'pending_approval',
         payment_method = p_method,
         payment_reference = v_ref,
         payment_expires_at = null,
         updated_at = now()
   where id = v_b.id;

  return jsonb_build_object(
    'ok', true,
    'request_id', v_req_id,
    'reference', v_ref,
    'booking_id', v_b.id
  );
end;
$$;
revoke all on function public.booking_request_manual_payment(uuid, text, text, text) from public, anon;
grant execute on function public.booking_request_manual_payment(uuid, text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Admin: approve / refuse manual service payments + mark 95% refund
-- ---------------------------------------------------------------------------
create or replace function public.service_booking_admin_approve(p_request_id uuid, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.service_booking_payment_requests%rowtype;
  v_b public.bookings%rowtype;
  v_past boolean;
begin
  if v_uid is null or public.is_admin() is distinct from true then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_req from public.service_booking_payment_requests where id = p_request_id for update;
  if not found or v_req.status is distinct from 'pending' then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into v_b from public.bookings where id = v_req.booking_id for update;
  if not found or v_b.status is distinct from 'pending_approval' then
    raise exception 'booking_state_invalid' using errcode = 'P0001';
  end if;

  v_past := v_b.starts_at <= now();

  update public.service_booking_payment_requests
     set status = 'approved', handled_by = v_uid, handled_at = now(),
         handled_note = nullif(btrim(coalesce(p_note, '')), ''), updated_at = now()
   where id = v_req.id;

  update public.bookings
     set status = 'approved', decided_at = now(), decision_reason = null,
         payment_expires_at = null, updated_at = now()
   where id = v_b.id;

  return jsonb_build_object('ok', true, 'booking_id', v_b.id, 'session_already_started', v_past);
end;
$$;
revoke all on function public.service_booking_admin_approve(uuid, text) from public, anon;
grant execute on function public.service_booking_admin_approve(uuid, text) to authenticated;

create or replace function public.service_booking_admin_refuse(
  p_request_id uuid, p_reason text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.service_booking_payment_requests%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_uid is null or public.is_admin() is distinct from true then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_reason is null or char_length(v_reason) > 300 then
    raise exception 'invalid_reason' using errcode = '22023';
  end if;
  select * into v_req from public.service_booking_payment_requests where id = p_request_id for update;
  if not found or v_req.status is distinct from 'pending' then
    raise exception 'not_found' using errcode = 'P0002';
  end if;

  update public.service_booking_payment_requests
     set status = 'rejected', handled_by = v_uid, handled_at = now(),
         handled_note = v_reason, updated_at = now()
   where id = v_req.id;

  update public.bookings
     set status = 'not_completed',
         not_completed_reason = 'admin_refused',
         decision_reason = v_reason,
         decided_at = now(),
         payment_expires_at = null,
         updated_at = now()
   where id = v_req.booking_id and status = 'pending_approval';

  return jsonb_build_object('ok', true, 'booking_id', v_req.booking_id);
end;
$$;
revoke all on function public.service_booking_admin_refuse(uuid, text) from public, anon;
grant execute on function public.service_booking_admin_refuse(uuid, text) to authenticated;

create or replace function public.service_booking_admin_mark_refund95(
  p_booking_id uuid, p_processed boolean default true
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or public.is_admin() is distinct from true then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.bookings
     set refund_95_status = case when p_processed then 'processed' else 'pending' end,
         refund_95_processed_at = case when p_processed then now() else null end,
         refund_95_processed_by = case when p_processed then v_uid else null end,
         updated_at = now()
   where id = p_booking_id
     and status = 'not_completed'
     and not_completed_reason = 'specialist_no_show';
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('ok', true, 'booking_id', p_booking_id);
end;
$$;
revoke all on function public.service_booking_admin_mark_refund95(uuid, boolean) from public, anon;
grant execute on function public.service_booking_admin_mark_refund95(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Expiry + presence + completion
-- ---------------------------------------------------------------------------
create or replace function public.booking_expire_pending_payments(p_limit integer default 100)
returns integer
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_n integer := 0;
begin
  with due as (
    select id from public.bookings
     where status = 'pending_payment'
       and payment_expires_at is not null
       and payment_expires_at <= now()
     order by payment_expires_at
     limit greatest(1, least(coalesce(p_limit, 100), 500))
     for update skip locked
  )
  update public.bookings b
     set status = 'not_completed',
         not_completed_reason = 'expired',
         cancelled_by = 'system',
         cancelled_at = now(),
         cancel_reason = 'payment_expired',
         payment_expires_at = null,
         updated_at = now()
    from due
   where b.id = due.id;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.booking_expire_pending_payments(integer) from public, anon, authenticated;
grant execute on function public.booking_expire_pending_payments(integer) to service_role;

create or replace function public.mentoring_presence_ping(p_booking_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_b public.bookings%rowtype;
  v_mentor uuid;
  v_session uuid;
begin
  if v_uid is null then
    raise exception 'auth_required' using errcode = '28000';
  end if;
  select * into v_b from public.bookings where id = p_booking_id;
  if not found or v_b.status is distinct from 'approved' then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if now() < v_b.starts_at or now() > v_b.ends_at then
    return jsonb_build_object('ok', false, 'reason', 'outside_window');
  end if;
  select bp.owner_id into v_mentor from public.business_profiles bp where bp.id = v_b.business_id;
  if v_mentor is distinct from v_uid then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select s.id into v_session from public.mentoring_sessions s
   where s.booking_id = v_b.id order by s.created_at desc limit 1;

  insert into public.mentoring_presence_pings (booking_id, session_id, mentor_id, pinged_at)
  values (v_b.id, v_session, v_uid, now());

  return jsonb_build_object('ok', true, 'pinged_at', now());
end;
$$;
revoke all on function public.mentoring_presence_ping(uuid) from public, anon;
grant execute on function public.mentoring_presence_ping(uuid) to authenticated, service_role;

/** Specialist present if pings cover >= 85% of session duration (30s buckets). */
create or replace function public.mentoring_specialist_presence_ok(p_booking_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_b public.bookings%rowtype;
  v_expected integer;
  v_got integer;
begin
  select * into v_b from public.bookings where id = p_booking_id;
  if not found then return false; end if;
  v_expected := greatest(1, ceil(extract(epoch from (v_b.ends_at - v_b.starts_at)) / 30.0));
  select count(*)::integer into v_got
    from (
      select date_trunc('second', pinged_at) - (extract(second from pinged_at)::int % 30) * interval '1 second' as bucket
        from public.mentoring_presence_pings
       where booking_id = p_booking_id
         and pinged_at >= v_b.starts_at
         and pinged_at <= v_b.ends_at
       group by 1
    ) x;
  return (v_got::numeric / v_expected::numeric) >= 0.85;
end;
$$;
revoke all on function public.mentoring_specialist_presence_ok(uuid) from public, anon, authenticated;
grant execute on function public.mentoring_specialist_presence_ok(uuid) to authenticated, service_role;

create or replace function public.booking_client_confirm_completion(p_booking_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_b public.bookings%rowtype;
begin
  if v_uid is null then
    perform public.booking_refuse(401, 'auth_required', 'Sign in.');
  end if;
  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found or v_b.user_id is distinct from v_uid then
    perform public.booking_refuse(404, 'booking_unavailable', 'Booking not found.');
  end if;
  if v_b.status is distinct from 'approved' or now() < v_b.ends_at then
    perform public.booking_refuse(409, 'booking_state_invalid', 'Session is not ready to confirm.');
  end if;
  if public.mentoring_specialist_presence_ok(v_b.id) is distinct from true then
    perform public.booking_refuse(409, 'booking_state_invalid', 'Specialist presence was insufficient.');
  end if;

  update public.bookings
     set status = 'completed',
         completion_confirmed_at = now(),
         completion_due_at = null,
         updated_at = now()
   where id = v_b.id;

  return jsonb_build_object('ok', true, 'booking_id', v_b.id);
end;
$$;
revoke all on function public.booking_client_confirm_completion(uuid) from public, anon;
grant execute on function public.booking_client_confirm_completion(uuid) to authenticated, service_role;

create or replace function public.booking_close_after_session(p_booking_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_b public.bookings%rowtype;
  v_mentor uuid;
  v_ok boolean;
begin
  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found or v_b.status is distinct from 'approved' then
    return jsonb_build_object('ok', false, 'reason', 'not_open');
  end if;
  if now() < v_b.ends_at then
    return jsonb_build_object('ok', false, 'reason', 'not_ended');
  end if;

  -- Members (customer or mentor) may close their own session; service_role has no auth.uid.
  if v_uid is not null then
    select bp.owner_id into v_mentor from public.business_profiles bp where bp.id = v_b.business_id;
    if v_uid is distinct from v_b.user_id and v_uid is distinct from v_mentor then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  -- Free sessions keep the previous housekeeping behaviour: complete when the window ends.
  if coalesce(v_b.price, 0) <= 0 then
    update public.bookings
       set status = 'completed', completion_confirmed_at = now(), updated_at = now()
     where id = v_b.id;
    return jsonb_build_object('ok', true, 'path', 'free_completed', 'presence_ok', true);
  end if;

  v_ok := public.mentoring_specialist_presence_ok(v_b.id);
  if v_ok then
    update public.bookings
       set completion_due_at = coalesce(completion_due_at, now() + interval '24 hours'),
           updated_at = now()
     where id = v_b.id and completion_due_at is null and completion_confirmed_at is null;
    return jsonb_build_object('ok', true, 'path', 'await_client_confirm', 'presence_ok', true);
  end if;

  update public.bookings
     set status = 'not_completed',
         not_completed_reason = 'specialist_no_show',
         refund_95_status = 'pending',
         updated_at = now()
   where id = v_b.id;

  return jsonb_build_object('ok', true, 'path', 'specialist_no_show', 'presence_ok', false);
end;
$$;
revoke all on function public.booking_close_after_session(uuid) from public, anon;
grant execute on function public.booking_close_after_session(uuid) to authenticated, service_role;

create or replace function public.booking_auto_complete_due(p_limit integer default 100)
returns integer
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_n integer := 0;
begin
  with due as (
    select id from public.bookings
     where status = 'approved'
       and completion_due_at is not null
       and completion_due_at <= now()
       and completion_confirmed_at is null
     order by completion_due_at
     limit greatest(1, least(coalesce(p_limit, 100), 500))
     for update skip locked
  )
  update public.bookings b
     set status = 'completed',
         completion_confirmed_at = now(),
         updated_at = now()
    from due
   where b.id = due.id;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.booking_auto_complete_due(integer) from public, anon, authenticated;
grant execute on function public.booking_auto_complete_due(integer) to service_role;

-- ---------------------------------------------------------------------------
-- 9. Card begin for service_booking (dedicated; does not touch credit_pack/ai_plan)
-- ---------------------------------------------------------------------------
create or replace function public.payment_begin_service_booking_checkout(
  p_booking_id uuid,
  p_livemode boolean default true
) returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  s public.payment_settings%rowtype;
  v_b public.bookings%rowtype;
  v_live public.payment_checkouts%rowtype;
  v_count integer;
  v_id uuid;
  v_amount bigint;
  v_currency text;
  v_snapshot jsonb;
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if p_booking_id is null or p_livemode is null then
    raise exception 'invalid_argument' using errcode = 'PT400';
  end if;
  if p_livemode is not true and not coalesce(public.is_admin(), false) then
    raise exception 'card_unavailable' using errcode = 'PT400';
  end if;

  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found or v_b.user_id is distinct from v_uid then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_b.status is distinct from 'pending_payment' then
    raise exception 'card_unavailable' using errcode = 'PT400';
  end if;
  if v_b.payment_expires_at is not null and v_b.payment_expires_at <= now() then
    update public.bookings
       set status = 'not_completed', not_completed_reason = 'expired',
           cancelled_by = 'system', cancelled_at = now(), cancel_reason = 'payment_expired',
           payment_expires_at = null, updated_at = now()
     where id = v_b.id;
    raise exception 'card_unavailable' using errcode = 'PT400';
  end if;

  v_amount := round(coalesce(v_b.price, 0) * 100)::bigint;
  v_currency := lower(coalesce(v_b.currency, ''));
  if v_amount < 1 or v_currency !~ '^[a-z]{3}$' then
    raise exception 'invalid_argument' using errcode = 'PT400';
  end if;

  select count(*) into v_count from public.payment_checkouts c
   where c.user_id = v_uid and c.purpose = 'service_booking' and c.created_at > now() - interval '1 hour';
  if v_count > 10 then
    raise exception 'too_many_attempts' using errcode = 'PT400';
  end if;

  select * into s from public.payment_settings st where st.id;
  select * into v_live from public.payment_checkouts c
   where c.user_id = v_uid and c.purpose = 'service_booking' and c.reference_id = p_booking_id
     and c.status in ('creating', 'open')
   for update;
  if found then
    if v_live.status = 'open' then
      if v_live.checkout_url is not null and v_live.amount_minor = v_amount and v_live.currency = v_currency
         and v_live.livemode = p_livemode
         and greatest(v_live.created_at, v_live.provider_open_at) > now() - make_interval(mins => s.reuse_minutes) then
        return jsonb_build_object(
          'checkout_id', v_live.id, 'purpose', 'service_booking', 'amount_minor', v_live.amount_minor,
          'currency', v_live.currency, 'livemode', v_live.livemode, 'name_key', 'service_booking',
          'snapshot', v_live.snapshot, 'reused', true, 'checkout_url', v_live.checkout_url);
      end if;
      if v_live.amount_minor is distinct from v_amount or v_live.currency is distinct from v_currency
         or v_live.livemode is distinct from p_livemode then
        update public.payment_checkouts set status = 'expired', checkout_url = null where id = v_live.id;
      else
        return jsonb_build_object(
          'needs_verify', true,
          'checkout_id', v_live.id,
          'provider_session_id', v_live.provider_session_id,
          'provider_payment_intent', v_live.provider_payment_intent,
          'checkout_url', v_live.checkout_url
        );
      end if;
    else
      if v_live.created_at > now() - interval '60 seconds' then
        raise exception 'checkout_in_progress' using errcode = 'PT400';
      end if;
      update public.payment_checkouts set status = 'failed', failure_code = 'create_unconfirmed', checkout_url = null
       where id = v_live.id;
    end if;
  end if;

  select count(*) into v_count from public.payment_checkouts c
   where c.user_id = v_uid and c.status in ('creating', 'open');
  if v_count >= 3 then
    raise exception 'too_many_attempts' using errcode = 'PT400';
  end if;

  v_snapshot := jsonb_build_object('booking_id', v_b.id, 'service_id', v_b.service_id);
  begin
    insert into public.payment_checkouts (purpose, livemode, user_id, reference_id, amount_minor, currency, snapshot)
    values ('service_booking', p_livemode, v_uid, v_b.id, v_amount, v_currency, v_snapshot)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'checkout_in_progress' using errcode = 'PT400';
  end;

  update public.bookings set checkout_id = v_id, updated_at = now() where id = v_b.id;

  return jsonb_build_object(
    'checkout_id', v_id, 'purpose', 'service_booking', 'amount_minor', v_amount, 'currency', v_currency,
    'livemode', p_livemode, 'name_key', 'service_booking', 'snapshot', v_snapshot,
    'reused', false, 'checkout_url', null);
end;
$$;
revoke all on function public.payment_begin_service_booking_checkout(uuid, boolean) from public, anon, service_role;
grant execute on function public.payment_begin_service_booking_checkout(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Housekeeping: payment holds, presence close, 24h auto-complete
-- ---------------------------------------------------------------------------
create or replace function public.booking_housekeeping()
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $$
declare
  v_expired integer;
  v_completed integer;
  v_unavailable integer;
  v_pay_expired integer;
  v_auto integer;
  v_closed integer := 0;
  r record;
begin
  with picked as (
    select b.id from public.bookings b
     where b.status = 'pending' and b.starts_at <= now()
     order by b.starts_at
     limit 500
       for update skip locked
  )
  update public.bookings b
     set status = 'cancelled', cancelled_by = 'system', cancel_reason = 'expired', cancelled_at = now()
    from picked
   where b.id = picked.id;
  get diagnostics v_expired = row_count;

  v_pay_expired := public.booking_expire_pending_payments(500);

  -- Paid mentoring: evaluate presence instead of blind complete.
  for r in
    select b.id from public.bookings b
     where b.status = 'approved'
       and b.ends_at <= now()
       and b.completion_confirmed_at is null
       and (b.completion_due_at is null or coalesce(b.price, 0) <= 0)
     order by b.ends_at
     limit 200
  loop
    perform public.booking_close_after_session(r.id);
    v_closed := v_closed + 1;
  end loop;

  v_auto := public.booking_auto_complete_due(500);
  v_completed := v_auto;

  with picked as (
    select b.id from public.business_profiles bp
      join public.bookings b on b.business_id = bp.id
     where bp.owner_id is null
       and b.status in ('pending', 'pending_payment', 'pending_approval', 'approved')
       and b.starts_at > now()
     order by b.starts_at
     limit 500
       for update of b skip locked
  )
  update public.bookings b
     set status = 'cancelled', cancelled_by = 'system', cancel_reason = 'specialist_unavailable', cancelled_at = now()
    from picked
   where b.id = picked.id;
  get diagnostics v_unavailable = row_count;

  return jsonb_build_object(
    'expired', v_expired,
    'payment_expired', v_pay_expired,
    'session_closed', v_closed,
    'completed', v_completed,
    'specialist_unavailable', v_unavailable
  );
end;
$$;
revoke all on function public.booking_housekeeping() from public, anon, authenticated;
grant execute on function public.booking_housekeeping() to service_role;
