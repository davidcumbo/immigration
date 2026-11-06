-- HIMMIH Ads — adding funds by bank transfer, with a reference (HA-…).
--
-- Until now an advertiser could only prepay by card (Stripe Checkout, ads_begin_deposit). This adds
-- the bank transfer the rest of the platform already offers, in the same shape as HIMMIH Business:
--   1. the advertiser chooses the amount (the card's own bounds) and gets a payment request with a
--      reference from the platform-wide registry (20261106150000_payment_references.sql);
--   2. they transfer that amount with the reference and send the proof in the support conversation on
--      immitrip.com, where HIMMIH gives the bank details;
--   3. an Ads administrator confirms it once the money has arrived — the ONLY path from a transfer to
--      the balance, through ads_ledger_post (idempotent on 'transfer:<id>'), audited as staff.
-- Nothing is charged by a request, and a request can be cancelled while it waits.
--
-- Behind its own switch `billing.transfer_deposits` (OFF): with it off nobody can ask for a transfer
-- and the Billing page shows only the card, exactly as today. Card deposits are not touched.
--
-- Replaces one function, ads_billing_overview(uuid), only if it is still the definition this file was
-- written against (or the one it writes), and keeps the previous one for rollback.
--
-- ROLLBACK (as postgres, in one transaction):
--   do $$ declare d jsonb; begin for d in select definition from public.ads_rollback_20261106150100 loop execute d #>> '{}'; end loop; end $$;
--   drop function if exists public.ads_admin_review_transfer_deposit(uuid, boolean, text);
--   drop function if exists public.ads_admin_transfer_deposits(text, text);
--   drop function if exists public.ads_cancel_transfer_deposit(uuid, uuid);
--   drop function if exists public.ads_request_transfer_deposit(uuid, bigint);
--   drop function if exists public.ads_transfer_deposit_json(public.ad_transfer_deposits);
--   drop table if exists public.ad_transfer_deposits;   -- only while it holds no confirmed transfer
--   delete from public.ads_settings where key = 'billing.transfer_deposits';
--   drop table if exists public.ads_rollback_20261106150100;
--
-- Not applied by this commit: rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

set local lock_timeout = '5s';

do $guard$
declare
  v_found text := md5(pg_get_functiondef(to_regprocedure('public.ads_billing_overview(uuid)')));
begin
  if to_regclass('public.payment_references') is null or to_regprocedure('public.payment_reference_new(text, text)') is null then
    raise exception 'apply 20261106150000_payment_references.sql first';
  end if;
  -- the definition this was written against, then the one this file writes
  if v_found is null or not (v_found = any (array['f06b2266e4bd85e9adc35e31c1450f5e', 'bbc1ce7884989491afa22997e7a466b4'])) then
    raise exception 'public.ads_billing_overview(uuid) is not the definition 20261106150100 was written against (md5 %), refusing to replace it', v_found;
  end if;
end
$guard$;

create table if not exists public.ads_rollback_20261106150100 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.ads_rollback_20261106150100 enable row level security;
revoke all on public.ads_rollback_20261106150100 from public, anon, authenticated, service_role;
insert into public.ads_rollback_20261106150100 (signature, definition)
select f.sig, to_jsonb(pg_get_functiondef(to_regprocedure(f.sig)))
  from (values ('public.ads_billing_overview(uuid)')) as f(sig)
 where to_regprocedure(f.sig) is not null
on conflict (signature) do nothing;

-- ---------------------------------------------------------------------------
-- 1. The switch (OFF)
-- ---------------------------------------------------------------------------
insert into public.ads_settings (key, value, is_public, description) values
  ('billing.transfer_deposits', 'false', true,
   'Advertisers can add funds by bank transfer with a reference (HA-…); an Ads administrator confirms each one when the money arrives.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Transfer requests
-- ---------------------------------------------------------------------------
create table if not exists public.ad_transfer_deposits (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references public.ad_accounts(id) on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  reference text not null unique check (reference ~ '^HA-[0-9A-Z]{8}$'),
  status text not null default 'PENDING' check (status in ('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED')),
  requested_by uuid references auth.users(id) on delete set null,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text check (review_note is null or char_length(review_note) <= 500),
  ledger_transaction_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One waiting transfer per account: a second request would only leave the advertiser unsure which to pay.
create unique index if not exists ad_transfer_deposits_one_pending_idx
  on public.ad_transfer_deposits (ad_account_id) where status = 'PENDING';
create index if not exists ad_transfer_deposits_account_idx on public.ad_transfer_deposits (ad_account_id, created_at desc);
create index if not exists ad_transfer_deposits_status_idx on public.ad_transfer_deposits (status, created_at);

comment on table public.ad_transfer_deposits is
  'HIMMIH Ads deposits by bank transfer: the request and its HA- reference; confirmed only by an Ads administrator (ads_admin_review_transfer_deposit).';

alter table public.ad_transfer_deposits enable row level security;
revoke all on public.ad_transfer_deposits from public, anon, authenticated;

/** One request as the advertiser and the staff screens read it. Internal. */
create or replace function public.ads_transfer_deposit_json(p_deposit public.ad_transfer_deposits)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'id', p_deposit.id, 'reference', p_deposit.reference, 'amount_cents', p_deposit.amount_cents,
    'currency', p_deposit.currency, 'status', p_deposit.status, 'created_at', p_deposit.created_at,
    'reviewed_at', p_deposit.reviewed_at, 'review_note', p_deposit.review_note);
$$;
revoke all on function public.ads_transfer_deposit_json(public.ad_transfer_deposits) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The advertiser: ask, and cancel while it waits
-- ---------------------------------------------------------------------------

/**
 * Creates the payment request. The advertiser chooses only HOW MUCH, within the card's own bounds; the
 * currency is the account's, the reference comes from the registry. Nothing moves until an Ads
 * administrator confirms the transfer.
 */
create or replace function public.ads_request_transfer_deposit(p_account_id uuid, p_amount_cents bigint)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_account public.ad_accounts%rowtype;
  v_min bigint := public.ads_setting_int('billing.min_deposit_cents', 2000);
  v_max bigint := public.ads_setting_int('billing.max_deposit_cents', 1000000);
  v_deposit public.ad_transfer_deposits%rowtype;
begin
  perform public.ads_require(p_account_id, 'billing.write');
  if not public.ads_flag('billing.transfer_deposits') then
    raise exception 'ads: bank transfer deposits are not available' using errcode = '42501';
  end if;
  if p_amount_cents is null or p_amount_cents < v_min or p_amount_cents > v_max then
    raise exception 'ads: deposits must be between % and % cents', v_min, v_max using errcode = '22023';
  end if;
  -- Serializes two requests for the same account, so the second reads the first instead of racing it.
  select * into v_account from public.ad_accounts a where a.id = p_account_id for update;
  if exists (select 1 from public.ad_transfer_deposits d where d.ad_account_id = p_account_id and d.status = 'PENDING') then
    raise exception 'ads: a bank transfer is already waiting; cancel it to request another' using errcode = '22023';
  end if;
  if (select count(*) from public.ad_transfer_deposits d
      where d.ad_account_id = p_account_id and d.created_at > now() - interval '1 day') >= 10 then
    raise exception 'ads: too many transfer requests today; try again tomorrow' using errcode = '54000';
  end if;

  insert into public.ad_transfer_deposits (ad_account_id, amount_cents, currency, reference, requested_by)
  values (p_account_id, p_amount_cents, v_account.currency, public.payment_reference_new('HA', 'ad_transfer_deposits'), auth.uid())
  returning * into v_deposit;
  perform public.ads_audit('payment.transfer_requested', p_account_id, 'ad_transfer_deposit', v_deposit.id,
    jsonb_build_object('amount_cents', v_deposit.amount_cents, 'currency', v_deposit.currency, 'reference', v_deposit.reference));
  return public.ads_transfer_deposit_json(v_deposit);
end;
$$;
revoke all on function public.ads_request_transfer_deposit(uuid, bigint) from public, anon;
grant execute on function public.ads_request_transfer_deposit(uuid, bigint) to authenticated;

/** Withdraws a request that still waits. Allowed with the switch off too, so nothing is left hanging. */
create or replace function public.ads_cancel_transfer_deposit(p_account_id uuid, p_deposit_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_deposit public.ad_transfer_deposits%rowtype;
begin
  perform public.ads_require(p_account_id, 'billing.write');
  update public.ad_transfer_deposits d
     set status = 'CANCELLED', updated_at = now()
   where d.id = p_deposit_id and d.ad_account_id = p_account_id and d.status = 'PENDING'
  returning * into v_deposit;
  if not found then
    raise exception 'ads: this bank transfer is no longer waiting' using errcode = '22023';
  end if;
  perform public.ads_audit('payment.transfer_cancelled', p_account_id, 'ad_transfer_deposit', v_deposit.id,
    jsonb_build_object('reference', v_deposit.reference));
  return public.ads_transfer_deposit_json(v_deposit);
end;
$$;
revoke all on function public.ads_cancel_transfer_deposit(uuid, uuid) from public, anon;
grant execute on function public.ads_cancel_transfer_deposit(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. HIMMIH: the queue, and the confirmation that credits the balance
-- ---------------------------------------------------------------------------

/**
 * The transfers for Ads staff: by status (PENDING by default; null = all) and, optionally, by part of
 * a reference or an account name. Any Ads staff member reads it; only an Ads administrator confirms.
 */
create or replace function public.ads_admin_transfer_deposits(p_status text default 'PENDING', p_query text default null)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
begin
  perform public.ads_admin_require(false);
  if p_status is not null and p_status not in ('PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED') then
    raise exception 'ads: invalid operation' using errcode = '22023';
  end if;
  if v_query is not null and char_length(v_query) > 120 then
    v_query := left(v_query, 120);
  end if;
  return jsonb_build_object(
    'enabled', public.ads_flag('billing.transfer_deposits'),
    'pending_count', (select count(*) from public.ad_transfer_deposits d where d.status = 'PENDING'),
    'items', coalesce((
      select jsonb_agg(x.item order by x.created_at desc) from (
        select d.created_at, public.ads_transfer_deposit_json(d) || jsonb_build_object(
                 'account', jsonb_build_object('id', a.id, 'name', a.name, 'verification_level', a.verification_level),
                 'requested_by_name', (select p.full_name from public.profiles p where p.id = d.requested_by)) as item
          from public.ad_transfer_deposits d
          join public.ad_accounts a on a.id = d.ad_account_id
         where (p_status is null or d.status = p_status)
           and (v_query is null
                or strpos(d.reference, upper(v_query)) > 0
                or strpos(lower(a.name), lower(v_query)) > 0)
         order by d.created_at desc
         limit 100
      ) x), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.ads_admin_transfer_deposits(text, text) from public, anon;
grant execute on function public.ads_admin_transfer_deposits(text, text) to authenticated;

/**
 * Confirms (the money with this reference is in HIMMIH's account: the balance goes up by the requested
 * amount) or rejects (with a reason the advertiser reads) a waiting transfer. Ads administrators only.
 * The ledger key 'transfer:<id>' makes a second confirmation impossible even if two clicks race.
 */
create or replace function public.ads_admin_review_transfer_deposit(p_deposit_id uuid, p_confirm boolean, p_note text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_deposit public.ad_transfer_deposits%rowtype;
  v_currency text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_post jsonb;
begin
  perform public.ads_admin_require(true);
  if p_confirm is null then
    raise exception 'ads: invalid operation' using errcode = '22023';
  end if;
  select * into v_deposit from public.ad_transfer_deposits d where d.id = p_deposit_id for update;
  if v_deposit.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if v_deposit.status <> 'PENDING' then
    raise exception 'ads: this bank transfer is no longer waiting' using errcode = '22023';
  end if;

  if p_confirm then
    select a.currency into v_currency from public.ad_accounts a where a.id = v_deposit.ad_account_id;
    if v_currency is distinct from v_deposit.currency then
      raise exception 'ads: the account currency changed; reject this transfer and ask for a new one' using errcode = '22023';
    end if;
    v_post := public.ads_ledger_post(v_deposit.ad_account_id, null, 'DEPOSIT', v_deposit.amount_cents,
      'transfer:' || v_deposit.id::text, v_deposit.reference, v_deposit.reference);
    update public.ad_transfer_deposits d
       set status = 'CONFIRMED', reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note,
           ledger_transaction_id = (v_post ->> 'transaction_id')::uuid, updated_at = now()
     where d.id = v_deposit.id
    returning * into v_deposit;
    perform public.ads_audit('payment.transfer_confirmed', v_deposit.ad_account_id, 'ad_transfer_deposit', v_deposit.id,
      jsonb_build_object('amount_cents', v_deposit.amount_cents, 'currency', v_deposit.currency, 'reference', v_deposit.reference), 'staff');
  else
    if v_note is null or char_length(v_note) < 5 then
      raise exception 'ads: a reason is required' using errcode = '22023';
    end if;
    update public.ad_transfer_deposits d
       set status = 'REJECTED', reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note, updated_at = now()
     where d.id = v_deposit.id
    returning * into v_deposit;
    perform public.ads_audit('payment.transfer_rejected', v_deposit.ad_account_id, 'ad_transfer_deposit', v_deposit.id,
      jsonb_build_object('reference', v_deposit.reference), 'staff');
  end if;
  return public.ads_transfer_deposit_json(v_deposit);
end;
$$;
revoke all on function public.ads_admin_review_transfer_deposit(uuid, boolean, text) from public, anon;
grant execute on function public.ads_admin_review_transfer_deposit(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. The Billing page reads the transfer too (unchanged otherwise)
-- ---------------------------------------------------------------------------
create or replace function public.ads_billing_overview(p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_require(p_account_id, 'billing.read');
  return jsonb_build_object(
    'ledger', (select jsonb_build_object('available_cents', l.available_cents, 'reserved_cents', l.reserved_cents,
                                         'spent_cents', l.spent_cents, 'deposited_cents', l.deposited_cents, 'currency', l.currency)
               from public.ad_ledger_accounts l where l.ad_account_id = p_account_id),
    'entries', coalesce((
      select jsonb_agg(row_to_json(e)::jsonb order by e.id desc) from (
        select e.transaction_id, e.entry_type, e.amount_cents, e.currency, e.delta_available_cents,
               e.available_after_cents, e.reserved_after_cents, e.campaign_id, e.reason, e.created_at,
               (select c.name from public.ad_campaigns c where c.id = e.campaign_id) as campaign_name, e.id
        from public.ad_ledger_entries e where e.ad_account_id = p_account_id order by e.id desc limit 100
      ) e), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'amount_cents', p.amount_cents, 'refunded_cents', p.refunded_cents,
                                          'currency', p.currency, 'status', p.status, 'created_at', p.created_at,
                                          'completed_at', p.completed_at) order by p.created_at desc)
      from (select * from public.ad_payments p where p.ad_account_id = p_account_id order by p.created_at desc limit 25) p
    ), '[]'::jsonb),
    'limits', jsonb_build_object(
      'min_deposit_cents', public.ads_setting_int('billing.min_deposit_cents', 2000),
      'max_deposit_cents', public.ads_setting_int('billing.max_deposit_cents', 1000000)),
    'transfer', jsonb_build_object(
      'enabled', public.ads_flag('billing.transfer_deposits'),
      'pending', (select public.ads_transfer_deposit_json(d) from public.ad_transfer_deposits d
                  where d.ad_account_id = p_account_id and d.status = 'PENDING' limit 1),
      'recent', coalesce((
        select jsonb_agg(x.item order by x.created_at desc) from (
          select d.created_at, public.ads_transfer_deposit_json(d) as item
            from public.ad_transfer_deposits d where d.ad_account_id = p_account_id
           order by d.created_at desc limit 25
        ) x), '[]'::jsonb))
  );
end;
$$;
revoke all on function public.ads_billing_overview(uuid) from public, anon;
grant execute on function public.ads_billing_overview(uuid) to authenticated;
