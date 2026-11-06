-- HIMMIH — a reference on every bank transfer (HP plans, HK credits, HT other payments).
--
-- HIMMIH sells its plans and credit packs by bank transfer through the support conversation: the
-- member chooses (ai_subscription_requests / ai_credit_purchase_requests), HIMMIH switches on the
-- "Pagar" button (payment_assistance_sessions), the member pays and says so (payment_claims), and
-- staff confirm. Until now nothing tied the money on the bank statement to the request: the member
-- typed what they liked in a note. From here, as on HIMMIH Business:
--   * a plan request carries an HP- reference, a credits request an HK- one, from the platform-wide
--     registry (20261106150000_payment_references.sql); choosing again keeps the request's reference;
--   * switching "Pagar" on gives the conversation an HT- reference, for a payment that is neither;
--   * the "Pagar" sheet shows the member their open references (fin_my_payment_references) and the
--     claim records the one they paid with (fin_create_payment_claim's new p_reference), checked to
--     be one of theirs;
--   * staff read the reference in the queues they already use (the columns are on the tables).
-- Requests already waiting, and "Pagar" sessions already on, get their reference here.
--
-- Replaces four functions, each only if it is still the definition this file was written against (or
-- the one it writes), and keeps the previous ones for rollback. fin_create_payment_claim gains a
-- trailing parameter with a default, so the five-argument call of a page still open keeps working.
--
-- ROLLBACK (as postgres, in one transaction):
--   drop function if exists public.fin_create_payment_claim(uuid, numeric, text, text, text, text);
--   do $$ declare d jsonb; begin for d in select definition from public.fin_rollback_20261106150300 loop execute d #>> '{}'; end loop; end $$;
--   revoke all on function public.fin_create_payment_claim(uuid, numeric, text, text, text) from public, anon, authenticated;
--   grant execute on function public.fin_create_payment_claim(uuid, numeric, text, text, text) to authenticated;
--   drop function if exists public.fin_my_payment_references();
--   drop function if exists public.fin_payment_reference_open(uuid, text);
--   drop table if exists public.fin_rollback_20261106150300;
--   (the four `reference` columns may stay: nullable, and unread by the previous functions)
--
-- Not applied by this commit: rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

set local lock_timeout = '5s';

do $guard$
declare
  v_fn record;
  v_claim text;
begin
  if to_regclass('public.payment_references') is null or to_regprocedure('public.payment_reference_new(text, text)') is null then
    raise exception 'apply 20261106150000_payment_references.sql first';
  end if;
  for v_fn in
    select f.signature, f.accepted, md5(pg_get_functiondef(to_regprocedure(f.signature))) as found
      from (values
        -- the definition this was written against, then the one this file writes
        ('public.ai_request_subscription(uuid, integer, text)', array['8cdc97465aae50144fa4de28b01a9f2a', '74ff3f813702a2b648e8d5dd2a3eb79d']),
        ('public.ai_request_credit_purchase(uuid, text)', array['7089068c2d3c2309cc7fb18c4d186da8', 'c6c5845d329016acb06de8725a90972a']),
        ('public.fin_set_payment_assistance(uuid, boolean)', array['6c6eade0346d3978a042f2da679533b0', '5db60cbb528543762db363c5f7945868'])
      ) as f(signature, accepted)
  loop
    if v_fn.found is null or not (v_fn.found = any (v_fn.accepted)) then
      raise exception '% is not the definition 20261106150300 was written against (md5 %), refusing to replace it',
        v_fn.signature, v_fn.found;
    end if;
  end loop;
  -- The claim gains a parameter: the five-argument function the first time, the six-argument one this
  -- file writes when it runs again.
  if to_regprocedure('public.fin_create_payment_claim(uuid, numeric, text, text, text)') is not null then
    v_claim := md5(pg_get_functiondef(to_regprocedure('public.fin_create_payment_claim(uuid, numeric, text, text, text)')));
    if v_claim <> 'fb79764ce26eda3aff0fc19809d60422' then
      raise exception 'public.fin_create_payment_claim(uuid, numeric, text, text, text) is not the definition 20261106150300 was written against (md5 %), refusing to replace it', v_claim;
    end if;
  else
    v_claim := md5(pg_get_functiondef(to_regprocedure('public.fin_create_payment_claim(uuid, numeric, text, text, text, text)')));
    if v_claim is distinct from 'fb7dfe70271e212f309e5b65cf25fd8a' then
      raise exception 'public.fin_create_payment_claim is not a definition 20261106150300 knows (md5 %), refusing to replace it', v_claim;
    end if;
  end if;
end
$guard$;

create table if not exists public.fin_rollback_20261106150300 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.fin_rollback_20261106150300 enable row level security;
revoke all on public.fin_rollback_20261106150300 from public, anon, authenticated, service_role;
insert into public.fin_rollback_20261106150300 (signature, definition)
select f.sig, to_jsonb(pg_get_functiondef(to_regprocedure(f.sig)))
  from (values ('public.ai_request_subscription(uuid, integer, text)'), ('public.ai_request_credit_purchase(uuid, text)'),
               ('public.fin_set_payment_assistance(uuid, boolean)'), ('public.fin_create_payment_claim(uuid, numeric, text, text, text)')) as f(sig)
 where to_regprocedure(f.sig) is not null
on conflict (signature) do nothing;

-- ---------------------------------------------------------------------------
-- 1. The references on the rows
-- ---------------------------------------------------------------------------
alter table public.ai_subscription_requests add column if not exists reference text;
alter table public.ai_subscription_requests drop constraint if exists ai_subscription_requests_reference_format;
alter table public.ai_subscription_requests add constraint ai_subscription_requests_reference_format
  check (reference is null or reference ~ '^HP-[0-9A-Z]{8}$');
create unique index if not exists ai_subscription_requests_reference_key on public.ai_subscription_requests (reference);

alter table public.ai_credit_purchase_requests add column if not exists reference text;
alter table public.ai_credit_purchase_requests drop constraint if exists ai_credit_purchase_requests_reference_format;
alter table public.ai_credit_purchase_requests add constraint ai_credit_purchase_requests_reference_format
  check (reference is null or reference ~ '^HK-[0-9A-Z]{8}$');
create unique index if not exists ai_credit_purchase_requests_reference_key on public.ai_credit_purchase_requests (reference);

-- The "Pagar" button's current reference: a new one each time HIMMIH switches the button on.
alter table public.payment_assistance_sessions add column if not exists reference text;
alter table public.payment_assistance_sessions drop constraint if exists payment_assistance_sessions_reference_format;
alter table public.payment_assistance_sessions add constraint payment_assistance_sessions_reference_format
  check (reference is null or reference ~ '^HT-[0-9A-Z]{8}$');
create unique index if not exists payment_assistance_sessions_reference_key on public.payment_assistance_sessions (reference);

-- The reference a member says they paid with (one of theirs, checked when the claim is made).
alter table public.payment_claims add column if not exists reference text;
alter table public.payment_claims drop constraint if exists payment_claims_reference_format;
alter table public.payment_claims add constraint payment_claims_reference_format
  check (reference is null or reference ~ '^H[KPT]-[0-9A-Z]{8}$');
create index if not exists payment_claims_reference_idx on public.payment_claims (reference) where reference is not null;

comment on column public.ai_subscription_requests.reference is 'HP- bank-transfer reference (payment_references). Kept when the member changes the plan of a waiting request.';
comment on column public.ai_credit_purchase_requests.reference is 'HK- bank-transfer reference (payment_references). Kept when the member changes the pack of a waiting request.';
comment on column public.payment_assistance_sessions.reference is 'HT- reference of the payment HIMMIH asked for when it last switched "Pagar" on (payment_references).';
comment on column public.payment_claims.reference is 'The reference the member paid with: one of their open HP-/HK-/HT- references when they claimed.';

-- What is already waiting gets its reference now.
update public.ai_subscription_requests r
   set reference = public.payment_reference_new('HP', 'ai_subscription_requests')
 where r.status = 'pending' and r.reference is null;
update public.ai_credit_purchase_requests r
   set reference = public.payment_reference_new('HK', 'ai_credit_purchase_requests')
 where r.status = 'pending' and r.reference is null;
update public.payment_assistance_sessions s
   set reference = public.payment_reference_new('HT', 'payment_assistance_sessions')
 where s.active and s.reference is null;

-- ---------------------------------------------------------------------------
-- 2. Choosing a plan or a pack: the same contract, plus the reference
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ai_request_subscription(
    p_plan_id UUID,
    p_cycles INT DEFAULT 1,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_plan public.ai_plans%ROWTYPE;
    v_request public.ai_subscription_requests%ROWTYPE;
    v_note TEXT := nullif(btrim(coalesce(p_note, '')), '');
    v_attempt INT := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_plan FROM public.ai_plans WHERE id = p_plan_id AND is_active;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Plano não encontrado ou inativo.' USING ERRCODE = 'P0002';
    END IF;
    IF v_plan.is_default OR v_plan.price_amount <= 0 THEN
        RAISE EXCEPTION 'Este plano não requer subscrição.' USING ERRCODE = '22023';
    END IF;
    IF p_cycles IS NULL OR p_cycles < 1 OR p_cycles > 24 THEN
        RAISE EXCEPTION 'Duração inválida.' USING ERRCODE = '22023';
    END IF;

    -- One waiting request per member: choosing again changes it and keeps its reference (a request
    -- from before references gets one now). Only a new request draws a new reference.
    LOOP
        v_attempt := v_attempt + 1;
        UPDATE public.ai_subscription_requests r
           SET plan_id = p_plan_id, cycles = p_cycles, note = v_note, updated_at = now(),
               reference = coalesce(r.reference, public.payment_reference_new('HP', 'ai_subscription_requests'))
         WHERE r.user_id = v_uid AND r.status = 'pending'
        RETURNING r.* INTO v_request;
        EXIT WHEN FOUND;
        BEGIN
            INSERT INTO public.ai_subscription_requests (user_id, plan_id, cycles, note, reference)
            VALUES (v_uid, p_plan_id, p_cycles, v_note, public.payment_reference_new('HP', 'ai_subscription_requests'))
            RETURNING * INTO v_request;
            EXIT;
        EXCEPTION WHEN unique_violation THEN
            -- Another tab created the waiting request first: change that one instead.
            IF v_attempt >= 3 THEN
                RAISE;
            END IF;
        END;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'request_id', v_request.id,
        'reference', v_request.reference,
        'plan_code', v_plan.code,
        'plan_name', v_plan.name,
        'price_amount', v_plan.price_amount,
        'currency', v_plan.currency,
        'billing_interval', v_plan.billing_interval,
        'cycles', p_cycles
    );
END;
$$;
REVOKE ALL ON FUNCTION public.ai_request_subscription(UUID, INT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_request_subscription(UUID, INT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.ai_request_credit_purchase(
    p_package_id UUID,
    p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_pkg public.ai_credit_packages%ROWTYPE;
    v_request public.ai_credit_purchase_requests%ROWTYPE;
    v_note TEXT := nullif(btrim(coalesce(p_note, '')), '');
    v_attempt INT := 0;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Não autorizado.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_pkg FROM public.ai_credit_packages WHERE id = p_package_id AND is_active;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pacote não encontrado ou inativo.' USING ERRCODE = 'P0002';
    END IF;

    -- As for plans: one waiting request per member, and it keeps its reference when the pack changes.
    LOOP
        v_attempt := v_attempt + 1;
        UPDATE public.ai_credit_purchase_requests r
           SET package_id = p_package_id, credits_amount = v_pkg.credits_amount, note = v_note, updated_at = now(),
               reference = coalesce(r.reference, public.payment_reference_new('HK', 'ai_credit_purchase_requests'))
         WHERE r.user_id = v_uid AND r.status = 'pending'
        RETURNING r.* INTO v_request;
        EXIT WHEN FOUND;
        BEGIN
            INSERT INTO public.ai_credit_purchase_requests (user_id, package_id, credits_amount, note, reference)
            VALUES (v_uid, p_package_id, v_pkg.credits_amount, v_note, public.payment_reference_new('HK', 'ai_credit_purchase_requests'))
            RETURNING * INTO v_request;
            EXIT;
        EXCEPTION WHEN unique_violation THEN
            IF v_attempt >= 3 THEN
                RAISE;
            END IF;
        END;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'request_id', v_request.id,
        'reference', v_request.reference,
        'package_name', v_pkg.name,
        'credits_amount', v_pkg.credits_amount,
        'price_cents', v_pkg.price_cents,
        'currency', v_pkg.currency
    );
END;
$$;
REVOKE ALL ON FUNCTION public.ai_request_credit_purchase(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_request_credit_purchase(UUID, TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. "Pagar": a new HT- reference each time HIMMIH switches it on
-- ---------------------------------------------------------------------------
create or replace function public.fin_set_payment_assistance(
  p_user_id uuid,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_session public.payment_assistance_sessions%rowtype;
  v_attempt integer := 0;
begin
  if not (select public.is_admin()) and not (select public.fin_can_manage()) then
    raise exception 'Admin or financial manager only' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if p_active is null then
    raise exception 'Active must be true or false' using errcode = '22023';
  end if;

  loop
    v_attempt := v_attempt + 1;
    -- Switching on (from off, or a session from before references) draws a new reference; switching
    -- off, or on again while on, keeps the one the member may already have paid with.
    update public.payment_assistance_sessions s set
      active = p_active,
      activated_by = case when p_active then v_uid else s.activated_by end,
      activated_at = case when p_active then now() else s.activated_at end,
      deactivated_by = case when p_active then s.deactivated_by else v_uid end,
      deactivated_at = case when p_active then s.deactivated_at else now() end,
      reference = case when p_active and (not s.active or s.reference is null)
                       then public.payment_reference_new('HT', 'payment_assistance_sessions')
                       else s.reference end,
      updated_at = now()
    where s.user_id = p_user_id
    returning s.* into v_session;
    exit when found;
    begin
      insert into public.payment_assistance_sessions (user_id, active, activated_by, activated_at, deactivated_by, deactivated_at, reference, updated_at)
      values (
        p_user_id, p_active,
        case when p_active then v_uid end, case when p_active then now() end,
        case when p_active then null else v_uid end, case when p_active then null else now() end,
        case when p_active then public.payment_reference_new('HT', 'payment_assistance_sessions') end,
        now()
      )
      returning * into v_session;
      exit;
    exception when unique_violation then
      if v_attempt >= 3 then
        raise;
      end if;
    end;
  end loop;

  perform public.fin_audit(
    case when p_active then 'payment_assistance_activated' else 'payment_assistance_deactivated' end,
    'payment_assistance_session', p_user_id, jsonb_build_object('reference', v_session.reference)
  );

  return jsonb_build_object('ok', true, 'user_id', p_user_id, 'active', p_active, 'reference', v_session.reference);
end;
$$;
revoke all on function public.fin_set_payment_assistance(uuid, boolean) from public, anon, authenticated;
grant execute on function public.fin_set_payment_assistance(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. The member's open references, and the claim that records one of them
-- ---------------------------------------------------------------------------

/** Whether a reference is one the member may pay with right now: their waiting plan or pack, or "Pagar". */
create or replace function public.fin_payment_reference_open(p_user_id uuid, p_reference text)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (select 1 from public.ai_subscription_requests r
                  where r.user_id = p_user_id and r.status = 'pending' and r.reference = p_reference)
      or exists (select 1 from public.ai_credit_purchase_requests r
                  where r.user_id = p_user_id and r.status = 'pending' and r.reference = p_reference)
      or exists (select 1 from public.payment_assistance_sessions s
                  where s.user_id = p_user_id and s.active and s.reference = p_reference);
$$;
revoke all on function public.fin_payment_reference_open(uuid, text) from public, anon, authenticated;

/**
 * What the member writes on the transfer: their waiting plan (HP), their waiting pack (HK) and, while
 * "Pagar" is on, the conversation's payment (HT) — with what each one is and its amount.
 */
create or replace function public.fin_my_payment_references()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(x.item order by x.sort, x.created_at) from (
      select 1 as sort, r.created_at, jsonb_build_object(
               'reference', r.reference, 'kind', 'plan', 'name', p.name, 'cycles', r.cycles,
               'billing_interval', p.billing_interval, 'amount', p.price_amount * r.cycles, 'currency', p.currency,
               'created_at', r.created_at) as item
        from public.ai_subscription_requests r
        join public.ai_plans p on p.id = r.plan_id
       where r.user_id = v_uid and r.status = 'pending' and r.reference is not null
      union all
      select 2, r.created_at, jsonb_build_object(
               'reference', r.reference, 'kind', 'credits', 'name', k.name, 'credits', r.credits_amount,
               'amount', round(k.price_cents / 100.0, 2), 'currency', upper(k.currency), 'created_at', r.created_at)
        from public.ai_credit_purchase_requests r
        join public.ai_credit_packages k on k.id = r.package_id
       where r.user_id = v_uid and r.status = 'pending' and r.reference is not null
      union all
      select 3, s.activated_at, jsonb_build_object('reference', s.reference, 'kind', 'payment', 'created_at', s.activated_at)
        from public.payment_assistance_sessions s
       where s.user_id = v_uid and s.active and s.reference is not null
    ) x), '[]'::jsonb);
end;
$$;
revoke all on function public.fin_my_payment_references() from public, anon, authenticated;
grant execute on function public.fin_my_payment_references() to authenticated;

-- The claim: unchanged, plus the reference the member paid with, which must be one of theirs.
drop function if exists public.fin_create_payment_claim(uuid, numeric, text, text, text);
create or replace function public.fin_create_payment_claim(
  p_bank_account_id uuid,
  p_amount numeric,
  p_currency text,
  p_category_code text default null,
  p_note text default null,
  p_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_category_id uuid;
  v_reference text := nullif(upper(btrim(coalesce(p_reference, ''))), '');
  v_id uuid;
begin
  if not exists (select 1 from public.payment_assistance_sessions where user_id = v_uid and active) then
    raise exception 'Payment assistance is not active for your conversation' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be positive' using errcode = '22023';
  end if;
  if not exists (select 1 from public.bank_accounts where id = p_bank_account_id and is_active) then
    raise exception 'Bank account not found or inactive' using errcode = 'P0002';
  end if;
  if p_currency not in (select code from public.financial_currencies) then
    raise exception 'Unknown currency %', p_currency using errcode = '22023';
  end if;
  if v_reference is not null and not public.fin_payment_reference_open(v_uid, v_reference) then
    raise exception 'This reference is not one of your open payments' using errcode = '22023';
  end if;

  if p_category_code is not null then
    select id into v_category_id from public.financial_categories where code = p_category_code;
  end if;

  insert into public.payment_claims (user_id, bank_account_id, category_id, amount_claimed, currency, note, reference)
  values (v_uid, p_bank_account_id, v_category_id, p_amount, p_currency, nullif(btrim(coalesce(p_note, '')), ''), v_reference)
  returning id into v_id;

  perform public.fin_audit('payment_claimed', 'payment_claim', v_id,
    jsonb_build_object('amount', p_amount, 'currency', p_currency, 'reference', v_reference));

  return jsonb_build_object('ok', true, 'claim_id', v_id, 'reference', v_reference);
end;
$$;
revoke all on function public.fin_create_payment_claim(uuid, numeric, text, text, text, text) from public, anon, authenticated;
grant execute on function public.fin_create_payment_claim(uuid, numeric, text, text, text, text) to authenticated;
