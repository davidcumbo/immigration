-- Embedded Payment Element (HandyPay PaymentIntent + Stripe Elements inside HIMMIH).
-- Hosted Checkout Sessions remain for ai_plan (subscriptions) and ad_deposit (ledger keyed by cs_).
-- One-shot HIMMIH / Business checkouts may open with provider_payment_intent and no session.

-- ---------------------------------------------------------------------------
-- 1. Open rows may carry a PaymentIntent instead of a Checkout Session
-- ---------------------------------------------------------------------------
alter table public.payment_checkouts
  drop constraint if exists payment_checkouts_open_has_session;

alter table public.payment_checkouts
  add constraint payment_checkouts_open_has_provider
  check (
    status <> 'open'
    or provider_session_id is not null
    or provider_payment_intent is not null
  );

-- One live row per PaymentIntent (same conflict model as sessions).
drop index if exists public.payment_checkouts_intent_idx;
create unique index payment_checkouts_intent_uidx
  on public.payment_checkouts (provider_payment_intent)
  where provider_payment_intent is not null;

-- Card purchases may be fulfilled from an embedded PaymentIntent (no cs_).
alter table public.ai_credit_purchases
  alter column provider_session_id drop not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.ai_credit_purchases'::regclass
       and conname = 'ai_credit_purchases_provider_ref_check'
  ) then
    alter table public.ai_credit_purchases
      add constraint ai_credit_purchases_provider_ref_check
      check (provider_session_id is not null or provider_payment_intent is not null);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Attach a PaymentIntent (creating -> open); never overwrite; never return secrets
-- ---------------------------------------------------------------------------
create or replace function public.payment_attach_payment_intent(
  p_checkout_id uuid,
  p_payment_intent text
) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
begin
  if p_payment_intent is null or p_payment_intent !~ '^pi_[A-Za-z0-9_-]{6,200}$' then
    raise exception 'invalid_argument' using errcode = 'PT400';
  end if;
  select * into c from public.payment_checkouts k where k.id = p_checkout_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_creating');
  end if;
  if c.status = 'open' and c.provider_payment_intent = p_payment_intent then
    return jsonb_build_object('ok', true, 'status', 'open');
  end if;
  if c.status <> 'creating' then
    return jsonb_build_object('ok', false, 'reason', 'not_creating');
  end if;
  if c.purpose in ('ai_plan', 'ad_deposit') then
    -- Subscriptions and Ads deposits stay on hosted sessions.
    return jsonb_build_object('ok', false, 'reason', 'not_creating');
  end if;
  if exists (
    select 1 from public.payment_checkouts k
     where k.provider_payment_intent = p_payment_intent and k.id <> c.id
  ) then
    return jsonb_build_object('ok', false, 'reason', 'intent_conflict');
  end if;
  update public.payment_checkouts
     set status = 'open',
         provider_payment_intent = p_payment_intent,
         checkout_url = null,
         opened_at = now(),
         provider_open_at = now()
   where id = c.id;
  return jsonb_build_object('ok', true, 'status', 'open');
end;
$$;
revoke all on function public.payment_attach_payment_intent(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_attach_payment_intent(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Confirm throttle: session OR payment intent
-- ---------------------------------------------------------------------------
create or replace function public.payment_touch_check(
  p_checkout_id uuid,
  p_min_interval_seconds integer,
  p_evidence boolean default false
) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
  v_allowed boolean;
begin
  if p_min_interval_seconds is null or p_min_interval_seconds < 0 then
    raise exception 'invalid_argument' using errcode = 'PT400';
  end if;
  select * into c from public.payment_checkouts k where k.id = p_checkout_id for update;
  if not found then
    raise exception 'not_found' using errcode = 'PT404';
  end if;
  v_allowed := c.status in ('open', 'expired')
    and (c.provider_session_id is not null or c.provider_payment_intent is not null)
    and (c.last_checked_at is null or c.last_checked_at <= now() - make_interval(secs => p_min_interval_seconds));
  update public.payment_checkouts
     set returned_at = case when p_evidence is true then now() else returned_at end,
         last_checked_at = case when v_allowed then now() else last_checked_at end
   where id = c.id;
  return jsonb_build_object(
    'allowed', v_allowed,
    'status', c.status,
    'provider_session_id', c.provider_session_id,
    'provider_payment_intent', c.provider_payment_intent
  );
end;
$$;
revoke all on function public.payment_touch_check(uuid, integer, boolean) from public, anon, authenticated, service_role;
grant execute on function public.payment_touch_check(uuid, integer, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Resolve subject also exposes the PaymentIntent id
-- ---------------------------------------------------------------------------
create or replace function public.payment_resolve_subject(
  p_session_id text default null,
  p_subscription_id text default null,
  p_order_id uuid default null,
  p_payment_intent text default null
) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
begin
  if (p_session_id is not null)::integer + (p_subscription_id is not null)::integer
     + (p_order_id is not null)::integer + (p_payment_intent is not null)::integer <> 1 then
    raise exception 'invalid_argument' using errcode = 'PT400';
  end if;
  if p_session_id is not null then
    select * into c from public.payment_checkouts k where k.provider_session_id = p_session_id;
  elsif p_subscription_id is not null then
    select * into c from public.payment_checkouts k where k.provider_subscription_id = p_subscription_id
     order by k.created_at desc limit 1;
  elsif p_order_id is not null then
    select * into c from public.payment_checkouts k where k.id = p_order_id;
  else
    select * into c from public.payment_checkouts k where k.provider_payment_intent = p_payment_intent
     order by k.created_at desc limit 1;
  end if;
  if not found then
    return jsonb_build_object('found', false);
  end if;
  return jsonb_build_object(
    'found', true,
    'checkout_id', c.id,
    'purpose', c.purpose,
    'status', c.status,
    'livemode', c.livemode,
    'provider_session_id', c.provider_session_id,
    'provider_subscription_id', c.provider_subscription_id,
    'provider_payment_intent', c.provider_payment_intent,
    'created_at', c.created_at
  );
end;
$$;
revoke all on function public.payment_resolve_subject(text, text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_resolve_subject(text, text, uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 5. needs_verify carries PaymentIntent when there is no hosted session
-- ---------------------------------------------------------------------------
create or replace function public.payment_begin_checkout(
  p_purpose text,
  p_item_id uuid default null,
  p_ad_account_id uuid default null,
  p_amount_minor bigint default null,
  p_livemode boolean default true
) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  s public.payment_settings%rowtype;
  g record;
  v_live public.payment_checkouts%rowtype;
  v_count integer;
  v_id uuid;
  v_reference uuid;
  v_currency text;
  v_amount bigint;
  v_pay jsonb;
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if not coalesce(p_purpose = any (array['credit_pack', 'ai_plan', 'ad_deposit']), false) or p_livemode is null then
    raise exception 'invalid_argument' using errcode = 'PT400';
  end if;
  -- A test-mode checkout is for platform admins only (D23): a test key never reaches the public.
  if p_livemode is not true and not coalesce(public.is_admin(), false) then
    raise exception 'card_unavailable' using errcode = 'PT400';
  end if;
  select count(*) into v_count from public.payment_checkouts c
   where c.user_id = v_uid and c.purpose = p_purpose and c.created_at > now() - interval '1 hour';
  if v_count > 10 then
    raise exception 'too_many_attempts' using errcode = 'PT400';
  end if;

  select * into g from public.payment_card_gate(p_purpose, p_item_id, p_ad_account_id);
  if g.open is not true then
    if g.reason = 'already_subscribed' then
      raise exception 'already_subscribed' using errcode = 'PT400';
    end if;
    if coalesce(public.is_admin(), false) then
      raise exception 'card_unavailable' using errcode = 'PT400', detail = coalesce(g.reason, 'unknown');
    end if;
    raise exception 'card_unavailable' using errcode = 'PT400';
  end if;
  select * into s from public.payment_settings st where st.id;

  if p_purpose = 'ad_deposit' then
    if p_amount_minor is null or p_amount_minor <= 0 then
      raise exception 'invalid_argument' using errcode = 'PT400';
    end if;
    select * into v_live from public.payment_checkouts c
     where c.user_id = v_uid and c.purpose = 'ad_deposit' and c.ad_account_id = p_ad_account_id
       and c.amount_minor = p_amount_minor and c.status = 'open' and c.checkout_url is not null
       and c.livemode = p_livemode
       and greatest(c.created_at, c.provider_open_at) > now() - make_interval(mins => s.reuse_minutes)
     order by c.created_at desc limit 1 for update;
    if found then
      return jsonb_build_object('checkout_id', v_live.id, 'purpose', v_live.purpose, 'amount_minor', v_live.amount_minor,
        'currency', v_live.currency, 'livemode', v_live.livemode, 'name_key', g.name_key, 'snapshot', v_live.snapshot,
        'reused', true, 'checkout_url', v_live.checkout_url);
    end if;
  else
    select * into v_live from public.payment_checkouts c
     where c.user_id = v_uid and c.purpose = p_purpose and c.reference_id = p_item_id and c.status in ('creating', 'open')
       for update;
    if found then
      if v_live.status = 'open' then
        if v_live.checkout_url is not null and v_live.amount_minor = g.amount_minor and v_live.currency = g.currency
           and v_live.livemode = p_livemode
           and greatest(v_live.created_at, v_live.provider_open_at) > now() - make_interval(mins => s.reuse_minutes) then
          return jsonb_build_object('checkout_id', v_live.id, 'purpose', v_live.purpose, 'amount_minor', v_live.amount_minor,
            'currency', v_live.currency, 'livemode', v_live.livemode, 'name_key', g.name_key, 'snapshot', v_live.snapshot,
            'reused', true, 'checkout_url', v_live.checkout_url);
        end if;
        if v_live.amount_minor is distinct from g.amount_minor or v_live.currency is distinct from g.currency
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
  end if;

  select count(*) into v_count from public.payment_checkouts c
   where c.user_id = v_uid and c.status in ('creating', 'open');
  if v_count >= 3 then
    raise exception 'too_many_attempts' using errcode = 'PT400';
  end if;

  if p_purpose = 'ad_deposit' then
    v_pay := public.ads_begin_deposit(p_ad_account_id, p_amount_minor);
    v_reference := (v_pay ->> 'payment_id')::uuid;
    v_currency := lower(v_pay ->> 'currency');
    v_amount := p_amount_minor;
  else
    v_reference := p_item_id;
    v_currency := g.currency;
    v_amount := g.amount_minor;
  end if;
  begin
    insert into public.payment_checkouts (purpose, livemode, user_id, reference_id, ad_account_id, amount_minor, currency, snapshot)
    values (p_purpose, p_livemode, v_uid, v_reference, case when p_purpose = 'ad_deposit' then p_ad_account_id end,
            v_amount, v_currency, g.snapshot)
    returning id into v_id;
  exception when unique_violation then
    raise exception 'checkout_in_progress' using errcode = 'PT400';
  end;
  return jsonb_build_object('checkout_id', v_id, 'purpose', p_purpose, 'amount_minor', v_amount, 'currency', v_currency,
    'livemode', p_livemode, 'name_key', g.name_key, 'snapshot', g.snapshot, 'reused', false, 'checkout_url', null);
end;
$$;
revoke all on function public.payment_begin_checkout(text, uuid, uuid, bigint, boolean) from public, anon, authenticated, service_role;
grant execute on function public.payment_begin_checkout(text, uuid, uuid, bigint, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Apply a paid/unpaid/canceled PaymentIntent (embedded Element path)
-- ---------------------------------------------------------------------------
create or replace function public.payment_apply_payment_intent(
  p_provider_payment_intent text,
  p_payment_status text,
  p_intent_status text,
  p_amount_total bigint,
  p_currency text,
  p_livemode boolean,
  p_metadata_ok boolean default true
) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  c public.payment_checkouts%rowtype;
  v_review text;
  v_credits integer;
  v_pack_name text;
  v_pack_id uuid;
  v_purchase_id uuid;
  v_balance integer;
  v_duplicate boolean := false;
  v_code text;
  v_name text;
  v_units integer;
begin
  if p_provider_payment_intent is null or p_provider_payment_intent !~ '^pi_[A-Za-z0-9_-]{6,200}$'
     or p_payment_status is null or p_livemode is null or p_metadata_ok is null then
    return jsonb_build_object('ok', false, 'reason', 'invalid_arguments');
  end if;

  select * into c from public.payment_checkouts k
   where k.provider_payment_intent = p_provider_payment_intent for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'unknown_intent');
  end if;
  if c.purpose in ('ai_plan', 'ad_deposit') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_arguments');
  end if;

  if c.status = 'completed' then
    return jsonb_build_object('ok', true, 'result', 'already_completed');
  elsif c.status in ('refunded', 'closed') then
    return jsonb_build_object('ok', true, 'result', 'already_handled');
  elsif c.status = 'review' then
    return jsonb_build_object('ok', false, 'reason', 'mismatch', 'review_reason', coalesce(c.review_reason, 'unknown'));
  end if;

  update public.payment_checkouts
     set last_provider_status = case when p_intent_status ~ '^[a-z_]{1,40}$' then p_intent_status end,
         last_provider_payment_status = case when p_payment_status ~ '^[a-z_]{1,40}$' then p_payment_status end,
         first_paid_at = case when p_payment_status = 'paid' then coalesce(first_paid_at, now()) else first_paid_at end,
         check_attempts = check_attempts + 1
   where id = c.id
  returning * into c;

  <<judge>>
  begin
    if c.livemode is distinct from p_livemode then
      v_review := 'livemode_mismatch'; exit judge;
    end if;

    if p_payment_status is distinct from 'paid' then
      if p_intent_status in ('canceled', 'cancelled') then
        if c.status = 'open' then
          update public.payment_checkouts set status = 'expired', checkout_url = null, last_checked_at = now() where id = c.id;
        end if;
        return jsonb_build_object('ok', true, 'result', 'expired');
      end if;
      update public.payment_checkouts set last_checked_at = now(), provider_open_at = now() where id = c.id;
      return jsonb_build_object('ok', true, 'result', 'not_paid');
    end if;

    if not p_metadata_ok then
      v_review := 'foreign_session'; exit judge;
    end if;

    if p_amount_total is null or p_currency is null then
      v_review := 'incomplete_facts'; exit judge;
    elsif p_amount_total is distinct from c.amount_minor then
      v_review := 'amount_mismatch'; exit judge;
    elsif lower(p_currency) is distinct from c.currency then
      v_review := 'currency_mismatch'; exit judge;
    end if;

    if c.purpose = 'credit_pack' then
      if c.user_id is null or not exists (select 1 from public.profiles p where p.id = c.user_id) then
        v_review := 'user_gone'; exit judge;
      end if;
      v_credits := case when jsonb_typeof(c.snapshot -> 'credits') = 'number' and (c.snapshot ->> 'credits') ~ '^[0-9]{1,9}$'
                        then (c.snapshot ->> 'credits')::integer end;
      if coalesce(v_credits, 0) <= 0 then
        v_review := 'item_gone'; exit judge;
      end if;
      select pk.id, pk.name into v_pack_id, v_pack_name from public.ai_credit_packages pk where pk.id = c.reference_id;
      update public.ai_credit_purchase_requests
         set status = 'superseded', handled_at = now(), handled_note = 'card:' || c.id::text
       where user_id = c.user_id and package_id = c.reference_id and status = 'pending';
      v_duplicate := exists (
        select 1 from public.ai_credit_purchase_requests r
         where r.user_id = c.user_id and r.package_id = c.reference_id and r.status = 'approved' and r.handled_at >= c.created_at);
      insert into public.ai_credit_purchases (user_id, package_id, credits_amount, amount_cents, currency, status,
                                              checkout_id, provider_session_id, provider_payment_intent)
      values (c.user_id, v_pack_id, v_credits, c.amount_minor::integer, c.currency, 'completed',
              c.id, null, c.provider_payment_intent)
      returning id into v_purchase_id;
      insert into public.ai_credit_wallets (id) values (c.user_id) on conflict (id) do nothing;
      update public.ai_credit_wallets
         set balance = balance + v_credits, lifetime_purchased = lifetime_purchased + v_credits
       where id = c.user_id
      returning balance into v_balance;
      insert into public.ai_credit_transactions (user_id, type, amount, balance_after, reason, related_purchase_id)
      values (c.user_id, 'purchase', v_credits, v_balance, left('Compra por cartão: ' || coalesce(v_pack_name, 'pacote de créditos'), 200), v_purchase_id);
      perform public.fin_audit('ai_credit_purchase_card', 'ai_credit_purchase', v_purchase_id,
        jsonb_build_object('checkout_id', c.id, 'credits', v_credits, 'amount_minor', c.amount_minor, 'currency', c.currency));

    elsif c.purpose in ('business_plan', 'business_credits') then
      if c.organization_id is null or not exists (select 1 from public.organizations o where o.id = c.organization_id) then
        v_review := 'organization_gone'; exit judge;
      end if;
      v_code := c.snapshot ->> 'code';
      v_name := c.snapshot ->> 'name';
      v_units := case when c.purpose = 'business_plan'
                        then case when jsonb_typeof(c.snapshot -> 'months') = 'number' and (c.snapshot ->> 'months') ~ '^[0-9]{1,2}$'
                                  then (c.snapshot ->> 'months')::integer end
                        else case when jsonb_typeof(c.snapshot -> 'credits') = 'number' and (c.snapshot ->> 'credits') ~ '^[0-9]{1,8}$'
                                  then (c.snapshot ->> 'credits')::integer end end;
      if v_code is null or v_name is null or coalesce(v_units, 0) <= 0
         or (c.purpose = 'business_plan' and v_units > 36) then
        v_review := 'item_gone'; exit judge;
      end if;
      if c.currency is distinct from 'usd' or c.amount_minor > 2147483647 then
        v_review := 'currency_mismatch'; exit judge;
      end if;
      if c.purpose = 'business_plan' then
        if not exists (select 1 from public.business_plans bp where bp.code = v_code) then
          v_review := 'plan_gone'; exit judge;
        end if;
        if not exists (select 1 from public.business_plan_payments p where p.checkout_id = c.id) then
          perform public.business_plan_extend(c.organization_id, v_code, v_name, v_units, c.amount_minor::integer,
                                              'card', null, c.id, null, null);
        end if;
      else
        if not exists (select 1 from public.business_credit_purchases p where p.checkout_id = c.id) then
          perform public.business_credit_record_purchase(c.organization_id,
            (select pk.code from public.business_ai_credit_packs pk where pk.code = v_code), v_name, v_units,
            c.amount_minor::integer, 'card', null, c.id, null, null);
        end if;
      end if;
      perform public.fin_audit('business_card_payment', 'payment_checkout', c.id,
        jsonb_build_object('purpose', c.purpose, 'organization_id', c.organization_id, 'code', v_code,
                           'amount_minor', c.amount_minor, 'currency', c.currency));
    else
      raise exception 'payment_apply_payment_intent: unknown purpose %', c.purpose;
    end if;

    update public.payment_checkouts
       set status = 'completed', completed_at = now(), checkout_url = null, last_checked_at = now(),
           review_reason = case when v_duplicate then 'duplicate_payment' end
     where id = c.id;
    if v_duplicate then
      perform public.payment_notify_admins('duplicate', c.id::text, 'Pagamento duplicado',
        'O membro pagou por cartão um pacote que o staff já tinha concedido à mão. Reembolsa o pagamento por cartão se for caso disso.');
    end if;
    return jsonb_build_object('ok', true, 'result', 'completed', 'purpose', c.purpose);
  end;

  update public.payment_checkouts
     set status = 'review', review_reason = v_review, checkout_url = null, last_checked_at = now()
   where id = c.id;
  perform public.fin_audit('payment_review', 'payment_checkout', c.id,
    jsonb_build_object('purpose', c.purpose, 'reason', v_review));
  perform public.payment_notify_admins('review', c.id::text, 'Pagamento por cartão por rever',
    'Um pagamento por cartão ficou em revisão (' || v_review || '). Nada foi entregue ao membro.');
  return jsonb_build_object('ok', false, 'reason', 'mismatch', 'review_reason', v_review);
end;
$$;
revoke all on function public.payment_apply_payment_intent(text, text, text, bigint, text, boolean, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.payment_apply_payment_intent(text, text, text, bigint, text, boolean, boolean)
  to service_role;

-- ---------------------------------------------------------------------------
-- 7. Sweeper: also poll open embedded PaymentIntents
-- ---------------------------------------------------------------------------
create or replace function public.payment_sweep_candidates(p_limit integer) returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, public
as $$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 100));
  v_out jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
           'checkout_id', q.id,
           'provider_session_id', q.provider_session_id,
           'provider_payment_intent', q.provider_payment_intent,
           'purpose', q.purpose,
           'livemode', q.livemode,
           'evidence', q.evidence
         ) order by q.evidence desc, coalesce(q.last_checked_at, q.created_at)), '[]'::jsonb)
    into v_out
    from (
      select w.*
        from (
          select k.id, k.provider_session_id, k.provider_payment_intent, k.purpose, k.livemode,
                 k.created_at, k.last_checked_at, k.check_attempts,
                 (k.returned_at is not null
                  or exists (
                    select 1 from public.payment_events e
                     where (e.subject ? 'session_id' and e.subject ->> 'session_id' = k.provider_session_id)
                        or (e.subject ? 'payment_intent_id' and e.subject ->> 'payment_intent_id' = k.provider_payment_intent)
                  )) as evidence
            from public.payment_checkouts k
           where k.status = 'open'
             and (k.provider_session_id is not null or k.provider_payment_intent is not null)
        ) w
       where coalesce(w.last_checked_at, w.created_at)
             <= now() - make_interval(mins => case when w.evidence then 3
                                                   else (array[3, 10, 30, 120, 360])[least(w.check_attempts, 4) + 1] end)
       order by w.evidence desc, coalesce(w.last_checked_at, w.created_at)
       limit v_limit
    ) q;
  return v_out;
end;
$$;
revoke all on function public.payment_sweep_candidates(integer) from public, anon, authenticated, service_role;
grant execute on function public.payment_sweep_candidates(integer) to service_role;

-- ---------------------------------------------------------------------------
-- 8. Staff refunds may target an embedded PaymentIntent
-- ---------------------------------------------------------------------------
create or replace function public.payment_admin_begin_refund(
  p_checkout_id uuid,
  p_amount_minor bigint,
  p_credits_action text,
  p_reason text,
  p_code text
) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  c public.payment_checkouts%rowtype;
  v_refusal text;
  v_left bigint;
  v_amount bigint;
  v_refund uuid;
begin
  if (select public.is_admin()) is distinct from true then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if p_credits_action is null or p_credits_action not in ('claw_back_unspent', 'keep')
     or (p_reason is not null and p_reason not in ('duplicate', 'fraudulent', 'requested_by_customer')) then
    raise exception 'invalid_argument' using errcode = 'PT400';
  end if;
  v_refusal := public.platform_check_security_code('card_payments', p_code);
  if v_refusal is not null then
    return jsonb_build_object('ok', false, 'reason', v_refusal);
  end if;

  select * into c from public.payment_checkouts k where k.id = p_checkout_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if c.status not in ('completed', 'review')
     or (c.provider_session_id is null and c.provider_payment_intent is null) then
    return jsonb_build_object('ok', false, 'reason', 'not_refundable');
  end if;
  if exists (select 1 from public.payment_refunds f where f.checkout_id = c.id and f.status in ('pending', 'unknown')) then
    return jsonb_build_object('ok', false, 'reason', 'refund_in_progress');
  end if;
  v_left := c.amount_minor - c.reversed_minor;
  if v_left <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'nothing_refundable');
  end if;
  if p_amount_minor is not null and (p_amount_minor <= 0 or p_amount_minor > v_left) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_amount');
  end if;
  v_amount := coalesce(p_amount_minor, v_left);

  begin
    insert into public.payment_refunds (checkout_id, amount_minor, credits_action, reason, requested_by)
    values (c.id, v_amount, p_credits_action, p_reason, v_uid)
    returning id into v_refund;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'refund_in_progress');
  end;
  perform public.worker_log_action('ai_credits', 'payment_refund_requested', 'payment_checkout', c.id);
  perform public.fin_audit('payment_refund_requested', 'payment_checkout', c.id,
    jsonb_build_object('refund_id', v_refund, 'amount_minor', v_amount, 'credits_action', p_credits_action, 'reason', p_reason));
  perform public.payment_notify_admins('refund', v_refund::text, 'Reembolso por cartão pedido',
    'Foi pedido um reembolso por cartão. Vê o painel de pagamentos.');
  return jsonb_build_object(
    'ok', true,
    'refund_id', v_refund,
    'provider_session_id', c.provider_session_id,
    'provider_payment_intent', c.provider_payment_intent,
    'livemode', c.livemode,
    'purpose', c.purpose,
    'refund_minor', v_amount
  );
end;
$$;
revoke all on function public.payment_admin_begin_refund(uuid, bigint, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_admin_begin_refund(uuid, bigint, text, text, text) to authenticated;
