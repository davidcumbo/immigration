-- Bank-transfer references for every product, each with the payer's name in it (the owner, 2026-11-06:
-- "o sistema de referência na transferência manter para todos", "unifique", "as referências devem estar com
-- nomes completos dos usuários" — the name inside the code: HK-MARIA-SANTOS-7F3K2Q).
--
-- One registry (public.payment_references, 20261106160300) hands out every reference, and every product
-- takes its reference the same way: a BEFORE trigger on the request row claims one in the registry, built
-- from the prefix of the product, the requester's name (capitals, no accents, at most 20 letters, whole
-- words) and a random code that keeps it unique. No request function is replaced — the triggers fill the
-- column and the functions' own RETURNING hands it back — so HandyPay's rules inside them stay as they are.
--
--   HP  HIMMIH plan                         ai_subscription_requests      (new column)
--   HK  HIMMIH credit pack                  ai_credit_purchase_requests   (new column)
--   HT  HIMMIH "Pagar" in the support chat  payment_assistance_sessions   (new column; a new one each time "Pagar" is switched on)
--   HA  HIMMIH Ads bank-transfer deposit    ad_manual_deposits            (HandyPay's; the HADS- code becomes HA-)
--   HB  HIMMIH Business plan                business_plan_requests        (now with the name)
--   HC  HIMMIH Business Panfilo.ai credits  business_credit_requests      (now with the name)
--
-- The registry also keeps who asked and their full name as written in the profile, for the staff queues.
-- "Já paguei" (fin_create_payment_claim) records which of the member's open references they paid with;
-- fin_my_payment_references() lists them for "Pagar" and the credits page. What is waiting today (plans,
-- packs, active "Pagar") gets its reference now.
--
-- Replaces: payment_reference_new(text, text) (by transfer_reference_new(text, text, uuid), which takes the requester;
-- the transfer_* names keep these helpers out of the card contract's payment_* functions, which payments_core.sql counts),
-- business_payment_reference_claim() and fin_create_payment_claim(uuid, numeric, text, text, text) (by a
-- six-argument version) — the last two only if they are still the definitions this file was written against.
-- Previous definitions are kept in public.fin_rollback_20261106170000.
--
-- ROLLBACK (as postgres, in one transaction; the references already handed out may stay):
--   do $$ declare d text; begin for d in select definition from public.fin_rollback_20261106170000 loop execute d; end loop; end $$;
--   drop function if exists public.fin_create_payment_claim(uuid, numeric, text, text, text, text);
--   drop function if exists public.fin_my_payment_references();
--   drop function if exists public.fin_payment_reference_open(uuid, text);
--   drop trigger if exists ai_subscription_requests_reference on public.ai_subscription_requests;
--   drop trigger if exists ai_credit_purchase_requests_reference on public.ai_credit_purchase_requests;
--   drop trigger if exists payment_assistance_sessions_reference on public.payment_assistance_sessions;
--   drop trigger if exists ad_manual_deposits_reference on public.ad_manual_deposits;
--   drop function if exists public.transfer_request_reference_claim();
--   drop function if exists public.transfer_reference_new(text, text, uuid);
--   drop function if exists public.transfer_reference_name(text);
--   (then re-run 20261106160300_payment_references.sql's payment_reference_new(text, text), which the restored
--    business_payment_reference_claim() calls, and restore the HADS- check on ad_manual_deposits.reference)
--
-- Rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

set local lock_timeout = '5s';

do $guard$
begin
  if to_regclass('public.payment_references') is null then
    raise exception 'apply 20261106160300_payment_references.sql first';
  end if;
  -- fin_create_payment_claim: the five-argument definition this file replaces, or this file's own (already applied).
  if to_regprocedure('public.fin_create_payment_claim(uuid, numeric, text, text, text)') is not null
     and md5(pg_get_functiondef(to_regprocedure('public.fin_create_payment_claim(uuid, numeric, text, text, text)')))
         <> 'fb79764ce26eda3aff0fc19809d60422' then
    raise exception 'refusing to replace it: fin_create_payment_claim(uuid, numeric, text, text, text) changed since this migration was written';
  end if;
  -- An Ads deposit reference in the old HADS- form would not fit the new check: none is expected (HandyPay's
  -- bank transfers had no request yet when this was written).
  -- (Nested: PL/pgSQL plans the whole condition, so the query must not be reached where the table is missing.)
  if to_regclass('public.ad_manual_deposits') is not null then
    if exists (select 1 from public.ad_manual_deposits where reference !~ '^HA(-[A-Z]+)*-[0-9A-Z]{6,8}$') then
      raise exception 'refusing: ad_manual_deposits holds references in the old HADS- form; migrate them first';
    end if;
  end if;
end
$guard$;

-- ---------------------------------------------------------------------------
-- 0. What this file replaces, kept for the rollback
-- ---------------------------------------------------------------------------
create table if not exists public.fin_rollback_20261106170000 (
  name text primary key,
  definition text not null,
  saved_at timestamptz not null default now()
);
alter table public.fin_rollback_20261106170000 enable row level security;
revoke all on public.fin_rollback_20261106170000 from public, anon, authenticated, service_role;
insert into public.fin_rollback_20261106170000 (name, definition)
select x.name, pg_get_functiondef(x.oid) from (values
  ('business_payment_reference_claim()', to_regprocedure('public.business_payment_reference_claim()')),
  ('fin_create_payment_claim(uuid, numeric, text, text, text)', to_regprocedure('public.fin_create_payment_claim(uuid, numeric, text, text, text)'))
) as x(name, oid)
where x.oid is not null
on conflict (name) do nothing;

-- ---------------------------------------------------------------------------
-- 1. The registry: the name inside the code, who asked, and every product's source
-- ---------------------------------------------------------------------------
alter table public.payment_references add column if not exists user_id uuid;
alter table public.payment_references add column if not exists full_name text;
alter table public.payment_references drop constraint if exists payment_references_format;
alter table public.payment_references add constraint payment_references_format
  check (reference ~ '^H[ABCKPT](-[A-Z]+)*-[0-9A-Z]{6,8}$' and char_length(reference) <= 40);
alter table public.payment_references drop constraint if exists payment_references_source;
alter table public.payment_references add constraint payment_references_source check (source in (
  'business_plan_requests', 'business_credit_requests', 'ai_subscription_requests',
  'ai_credit_purchase_requests', 'payment_assistance_sessions', 'ad_manual_deposits'));
create index if not exists payment_references_user_idx on public.payment_references (user_id) where user_id is not null;
comment on column public.payment_references.user_id is 'Who the reference was handed out for (the requester).';
comment on column public.payment_references.full_name is 'Their full name as written in the profile when the reference was made.';

/**
 * The name part of a reference: capitals without accents, letters only, words joined by "-", whole words up
 * to 20 letters (a first word longer than that is cut). NULL when the name has no letter at all.
 */
create or replace function public.transfer_reference_name(p_full_name text)
returns text language plpgsql immutable security definer
set search_path = pg_catalog, public
as $$
declare
  v_plain text := regexp_replace(upper(translate(coalesce(p_full_name, ''),
    'áÁàÀâÂãÃäÄåÅāĀăĂąĄçÇćĆčČďĎđĐéÉèÈêÊëËēĒėĖęĘěĚíÍìÌîÎïÏīĪįĮıIłŁñÑńŃňŇóÓòÒôÔõÕöÖøØōŌőŐŕŔřŘśŚšŠşŞșȘťŤțȚúÚùÙûÛüÜūŪůŮűŰųŲýÝÿŸžŽźŹżŻ',
    'AAAAAAAAAAAAAAAAAACCCCCCDDDDEEEEEEEEEEEEEEEEIIIIIIIIIIIIIILLNNNNNNOOOOOOOOOOOOOOOORRRRSSSSSSSSTTTTUUUUUUUUUUUUUUUUYYYYZZZZZZ')),
    '[^A-Z]+', ' ', 'g');
  v_word text;
  v_out text := '';
begin
  foreach v_word in array regexp_split_to_array(btrim(v_plain), ' +') loop
    continue when v_word = '';
    if v_out = '' then
      v_out := left(v_word, 20);
    elsif char_length(v_out) + 1 + char_length(v_word) <= 20 then
      v_out := v_out || '-' || v_word;
    else
      exit;
    end if;
  end loop;
  return nullif(v_out, '');
end;
$$;
revoke all on function public.transfer_reference_name(text) from public, anon, authenticated, service_role;

/**
 * Claims a new reference for one kind of request, made for the member who asked, and returns it:
 * prefix, their name, a random code (HK-MARIA-SANTOS-7F3K2Q). The prefix must match the table. Without a
 * name the code is longer (HK-7F3K2Q9A). Collisions are retried; the caller's transaction owns the claim.
 */
create or replace function public.transfer_reference_new(p_prefix text, p_source text, p_user_id uuid)
returns text language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_expected text := case p_prefix
    when 'HB' then 'business_plan_requests'
    when 'HC' then 'business_credit_requests'
    when 'HP' then 'ai_subscription_requests'
    when 'HK' then 'ai_credit_purchase_requests'
    when 'HT' then 'payment_assistance_sessions'
    when 'HA' then 'ad_manual_deposits'
  end;
  v_full_name text;
  v_name text;
  v_reference text;
  v_attempt integer := 0;
begin
  if v_expected is null or p_source is null or v_expected <> p_source then
    raise exception 'payment reference: unknown prefix % for %', coalesce(p_prefix, 'null'), coalesce(p_source, 'null')
      using errcode = '22023';
  end if;
  select nullif(btrim(p.full_name), '') into v_full_name from public.profiles p where p.id = p_user_id;
  v_name := public.transfer_reference_name(v_full_name);
  loop
    v_attempt := v_attempt + 1;
    v_reference := p_prefix
      || coalesce('-' || v_name, '')
      || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, case when v_name is null then 8 else 6 end));
    begin
      insert into public.payment_references (reference, source, user_id, full_name)
      values (v_reference, p_source, p_user_id, v_full_name);
      return v_reference;
    exception when unique_violation then
      if v_attempt >= 5 then
        raise;
      end if;
    end;
  end loop;
end;
$$;
revoke all on function public.transfer_reference_new(text, text, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. HIMMIH Business (HB/HC): the same trigger, now with the requester's name
-- ---------------------------------------------------------------------------
create or replace function public.business_payment_reference_claim()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  new.reference := public.transfer_reference_new(split_part(new.reference, '-', 1), tg_table_name::text, new.requested_by);
  return new;
end;
$$;
revoke all on function public.business_payment_reference_claim() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. The format check of the request tables that already carry a reference (HB, HC, and HIMMIH Ads' HA —
--    HandyPay's bank-transfer deposits, whose HADS- code becomes HA- with the name). Each table is changed
--    when it exists, so every product's test runner exercises its own part; production has them all.
-- ---------------------------------------------------------------------------
do $checks$
declare
  v_name text;
  v_table text;
  v_prefix text;
begin
  foreach v_table in array array['business_plan_requests', 'business_credit_requests', 'ad_manual_deposits'] loop
    continue when to_regclass(format('public.%I', v_table)) is null;
    -- The format checks (unnamed when the tables were created): looked up, never assumed.
    for v_name in
      select c.conname from pg_constraint c
       where c.conrelid = format('public.%I', v_table)::regclass and c.contype = 'c'
         and pg_get_constraintdef(c.oid) like '%reference%~%'
    loop
      execute format('alter table public.%I drop constraint %I', v_table, v_name);
    end loop;
    v_prefix := case v_table when 'business_plan_requests' then 'HB' when 'business_credit_requests' then 'HC' else 'HA' end;
    execute format('alter table public.%I add constraint %I check (reference ~ %L)',
      v_table, v_table || '_reference_format', '^' || v_prefix || '(-[A-Z]+)*-[0-9A-Z]{6,8}$');
  end loop;
end
$checks$;

-- The previous two-argument generator has no caller left.
drop function if exists public.payment_reference_new(text, text);

-- ---------------------------------------------------------------------------
-- 4. HIMMIH plans (HP), credit packs (HK) and "Pagar" (HT)
-- ---------------------------------------------------------------------------

/**
 * The reference a new request row takes, for the tables whose rows are made by functions that do not know
 * about references (HP, HK, HA) or are switched on and off (HT). A waiting plan or pack keeps its reference
 * when the member changes it (the upsert never reaches a new row); "Pagar" takes a new one each time it is
 * switched on.
 */
create or replace function public.transfer_request_reference_claim()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_existing text;
begin
  if tg_table_name = 'ai_subscription_requests' then
    if new.reference is null then
      -- An upsert onto the member's waiting request never inserts: claim nothing it would throw away.
      select r.reference into v_existing from public.ai_subscription_requests r
       where r.user_id = new.user_id and r.status = 'pending' and r.reference is not null limit 1;
      new.reference := coalesce(v_existing, public.transfer_reference_new('HP', 'ai_subscription_requests', new.user_id));
    end if;
  elsif tg_table_name = 'ai_credit_purchase_requests' then
    if new.reference is null then
      select r.reference into v_existing from public.ai_credit_purchase_requests r
       where r.user_id = new.user_id and r.status = 'pending' and r.reference is not null limit 1;
      new.reference := coalesce(v_existing, public.transfer_reference_new('HK', 'ai_credit_purchase_requests', new.user_id));
    end if;
  elsif tg_table_name = 'payment_assistance_sessions' then
    if new.active and (tg_op = 'INSERT' or old.active is distinct from true) then
      new.reference := public.transfer_reference_new('HT', 'payment_assistance_sessions', new.user_id);
    end if;
  elsif tg_table_name = 'ad_manual_deposits' then
    new.reference := public.transfer_reference_new('HA', 'ad_manual_deposits', new.requested_by);
  else
    raise exception 'transfer_request_reference_claim: not for %', tg_table_name using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.transfer_request_reference_claim() from public, anon, authenticated, service_role;

-- The columns, checks, triggers and the references of what is already waiting — table by table, when the
-- table exists (production has them all; each product's test runner has its own).
do $tables$
declare
  v_table text;
  v_prefix text;
begin
  foreach v_table in array array['ai_subscription_requests', 'ai_credit_purchase_requests', 'payment_assistance_sessions'] loop
    continue when to_regclass(format('public.%I', v_table)) is null;
    v_prefix := case v_table when 'ai_subscription_requests' then 'HP' when 'ai_credit_purchase_requests' then 'HK' else 'HT' end;
    execute format('alter table public.%I add column if not exists reference text', v_table);
    execute format('alter table public.%I drop constraint if exists %I', v_table, v_table || '_reference_format');
    execute format('alter table public.%I add constraint %I check (reference is null or reference ~ %L)',
      v_table, v_table || '_reference_format', '^' || v_prefix || '(-[A-Z]+)*-[0-9A-Z]{6,8}$');
    execute format('create unique index if not exists %I on public.%I (reference)', v_table || '_reference_key', v_table);
    execute format('drop trigger if exists %I on public.%I', v_table || '_reference', v_table);
    execute format('create trigger %I before %s on public.%I for each row execute function public.transfer_request_reference_claim()',
      v_table || '_reference', case when v_table = 'payment_assistance_sessions' then 'insert or update of active' else 'insert' end, v_table);
  end loop;

  if to_regclass('public.ai_subscription_requests') is not null then
    comment on column public.ai_subscription_requests.reference is 'HP- bank-transfer reference with the member''s name (payment_references). Kept when the member changes the plan of a waiting request.';
    update public.ai_subscription_requests r
       set reference = public.transfer_reference_new('HP', 'ai_subscription_requests', r.user_id)
     where r.status = 'pending' and r.reference is null;
  end if;
  if to_regclass('public.ai_credit_purchase_requests') is not null then
    comment on column public.ai_credit_purchase_requests.reference is 'HK- bank-transfer reference with the member''s name (payment_references). Kept when the member changes the pack of a waiting request.';
    update public.ai_credit_purchase_requests r
       set reference = public.transfer_reference_new('HK', 'ai_credit_purchase_requests', r.user_id)
     where r.status = 'pending' and r.reference is null;
  end if;
  if to_regclass('public.payment_assistance_sessions') is not null then
    comment on column public.payment_assistance_sessions.reference is 'HT- reference of the payment HIMMIH TRIP asked for when it last switched "Pagar" on (payment_references).';
    update public.payment_assistance_sessions s
       set reference = public.transfer_reference_new('HT', 'payment_assistance_sessions', s.user_id)
     where s.active and s.reference is null;
  end if;

  if to_regclass('public.payment_claims') is not null then
    alter table public.payment_claims add column if not exists reference text;
    alter table public.payment_claims drop constraint if exists payment_claims_reference_format;
    alter table public.payment_claims add constraint payment_claims_reference_format
      check (reference is null or reference ~ '^H[KPT](-[A-Z]+)*-[0-9A-Z]{6,8}$');
    create index if not exists payment_claims_reference_idx on public.payment_claims (reference) where reference is not null;
    comment on column public.payment_claims.reference is 'The reference the member paid with: one of their open HP-/HK-/HT- references when they claimed.';
  end if;

  if to_regclass('public.ad_manual_deposits') is not null then
    comment on column public.ad_manual_deposits.reference is 'HA- bank-transfer reference with the requester''s name (payment_references).';
    drop trigger if exists ad_manual_deposits_reference on public.ad_manual_deposits;
    create trigger ad_manual_deposits_reference
      before insert on public.ad_manual_deposits
      for each row execute function public.transfer_request_reference_claim();
  end if;
end
$tables$;

-- ---------------------------------------------------------------------------
-- 5. The member's open references, and the claim that records one of them
-- ---------------------------------------------------------------------------

/** Whether a reference is one the member may pay with right now: their waiting plan or pack, or "Pagar". */
create or replace function public.fin_payment_reference_open(p_user_id uuid, p_reference text)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  return exists (select 1 from public.ai_subscription_requests r
                  where r.user_id = p_user_id and r.status = 'pending' and r.reference = p_reference)
      or exists (select 1 from public.ai_credit_purchase_requests r
                  where r.user_id = p_user_id and r.status = 'pending' and r.reference = p_reference)
      or exists (select 1 from public.payment_assistance_sessions s
                  where s.user_id = p_user_id and s.active and s.reference = p_reference);
end;
$$;
revoke all on function public.fin_payment_reference_open(uuid, text) from public, anon, authenticated, service_role;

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

notify pgrst, 'reload schema';
