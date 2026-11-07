-- Bank-transfer evidence: the date and time, the member's location and an automatic selfie with every bank-transfer
-- request, in every product (the owner, 2026-11-06: the reference carries "a data e hora (hora, minuto, segundo) e a
-- localização, tudo junto sem hífen — o sistema sabe separar cada parte"; "selfie automática: o membro só autoriza";
-- staff see it all, open the selfie and may delete it; the selfie goes 90 days after the request is resolved).
--
-- DESIGN
--   * A reference becomes PREFIX-CODE-NAME-STAMP: the unique code right after the prefix (the owner, 2026-11-06: a bank
--     that truncates the description at 18–35 characters still keeps PREFIX-CODE). STAMP is the UTC moment the request
--     was made, YYYYMMDDHHMMSS, immediately followed (no separator) by the location when HIMMIH TRIP has one: [NS] + 6
--     digits (|lat| x 10000) + [EW] + 7 digits (|lng| x 10000) — about 10 m. HK-7F3K2Q-MARIA-SANTOS-20261106153045S088383E0132344;
--     without a location HK-7F3K2Q-MARIA-SANTOS-20261106153045; without a name HK-7F3K2Q9A-20261106153045.
--     References already issued (PREFIX-NAME-CODE, and 160300's PREFIX-CODE) stay valid: every format check accepts them.
--   * The name part is the member's COMPLETE name (the owner, 2026-11-06: "deve conter também nome completo do usuário na
--     referência"): every word, in order, capitals without accents, letters only, joined by "-" — no 20-letter cut any
--     more (JOAO-DA-SILVA-CONCEICAO-PEREIRA). Length <= 140, what a bank's remittance field holds: only a name beyond
--     100 letters (which no real name reaches) keeps its first whole words up to 100, so a request can never fail on it.
--   * public.transfer_evidence: what HIMMIH TRIP recorded on the member's device just before the request — the
--     location (4 decimals), the selfie's private R2 key (private/transfer-evidence/<user>/<uuid>.jpg|webp), when
--     each was taken, the network country and user agent the Worker saw. RLS on, no grant to any client role: it is
--     reached only through the definer functions below.
--   * Recording is the Worker's alone (transfer_evidence_record, service_role): it has just measured and stored the
--     selfie's bytes (worker/transferEvidence.ts) and passes the member id from the verified session — so no row can
--     point at a key nobody uploaded and no browser can name another member. (The brief proposed the member's own
--     token; with it any member could record rows by hand, pointing at keys that do not exist and with a forged
--     network country. Written here as the reason for the change.)
--   * transfer_reference_new() stamps the member's freshest UNUSED evidence for the same product (recorded <= 15
--     minutes ago) into the reference and marks it used with that reference. No evidence: date and time only. One
--     evidence row stamps at most one reference (reference unique, used_at set under a row lock).
--   * "Pagar" (HT): the member is not there when staff switch it on, so switching it on no longer claims a reference;
--     the member's screen claims it after HIMMIH TRIP has recorded the evidence, with
--     transfer_open_payment_references(true) (idempotent). fin_my_payment_references() keeps listing it, and
--     fin_create_payment_claim keeps its rule (the reference must be one of the member's open ones).
--   * Staff: the evidence of the references a queue shows — transfer_evidence_staff_list (HP/HK/HT: ai_can_manage() or
--     fin_can_view()), ads_admin_transfer_evidence (HA: Ads staff), business_admin_transfer_evidence (HB/HC: Business
--     staff), each gateway reaching only its own namespace — transfer_evidence_photo_key(id) for the Worker that streams
--     the selfie, transfer_evidence_delete_photo(id) for staff who MANAGE the product (HIMMIH TRIP: is_admin(),
--     fin_can_manage() or ai_can_manage(); Ads / Business: their admins). Every listing (one line, not one per
--     reference), view and deletion goes to the STAFF audit log only (fin_audit), never to a log the customer's own
--     people read (ad_audit_logs, organization_audit_logs).
--   * Retention: transfer_evidence_purge_due(limit) (service_role, called by the Worker's cron) selects in SQL only what
--     is due, oldest first: evidence no request used within 24 hours (deleted entirely), the selfie of a request
--     resolved 90 days ago, and every selfie 180 days after it was taken even if its request is still open; with those a
--     staff deletion left in R2, and FIRST the keys of evidence that was deleted (the member's account went: a BEFORE
--     DELETE trigger queues them in transfer_evidence_purge_queue). transfer_evidence_forget_keys(ids) clears the keys and
--     the queue once the objects are gone. The rows go with the member's account (user_id → profiles ON DELETE CASCADE).
--   * In the new form the code is unique per prefix (a partial unique index on the registry), so PREFIX-CODE alone names
--     one request; a repeated draw is one more retry of the generator.
--
-- REPLACES (each guarded: the definition must still be 20261106170000's, or this file's own when applied again).
-- The production md5 of these two definitions cannot be known from here (pg_get_functiondef depends on the server),
-- so the guard is on distinctive substrings of every branch of the 170000 text instead:
--   public.transfer_reference_new(text, text, uuid)   — the stamp and the evidence
--   public.transfer_request_reference_claim()         — "Pagar" no longer claims at activation
--   public.transfer_reference_name(text)              — the complete name (no 20-letter cut)
-- Changes every reference format check: payment_references_format, <table>_reference_format on ai_subscription_requests,
-- ai_credit_purchase_requests, payment_assistance_sessions, ad_manual_deposits, business_plan_requests,
-- business_credit_requests, and payment_claims_reference_format (each when its table exists).
-- Previous definitions are kept in public.fin_rollback_20261106170400.
--
-- ROLLBACK (as postgres, in one transaction) — ROLL THE FRONTENDS BACK FIRST, then the Worker, then this: the new frontends
-- read the member's references only through transfer_open_payment_references; dropping it with a new frontend live blanks
-- every member's reference list. docs/runbooks/transfer-evidence.md has the order.
--   do $$ declare d text; begin for d in select definition from public.fin_rollback_20261106170400 loop execute d; end loop; end $$;
--   drop function if exists public.transfer_open_payment_references(boolean);
--   drop function if exists public.transfer_evidence_record(uuid, text, text, timestamptz, numeric, numeric, numeric, timestamptz, text, text);
--   drop function if exists public.transfer_evidence_staff_list(text[]);
--   drop function if exists public.ads_admin_transfer_evidence(text[]);
--   drop function if exists public.business_admin_transfer_evidence(text[]);
--   drop function if exists public.transfer_evidence_list(text[], text[]);
--   drop function if exists public.transfer_evidence_for_member(uuid);
--   drop function if exists public.transfer_evidence_photo_key(uuid);
--   drop function if exists public.transfer_evidence_delete_photo(uuid);
--   drop function if exists public.transfer_evidence_purge_due(integer);
--   drop function if exists public.transfer_evidence_forget_keys(uuid[]);
--   drop function if exists public.transfer_evidence_audit(text, uuid, jsonb);
--   drop function if exists public.transfer_evidence_staff_may_manage(text);
--   drop function if exists public.transfer_evidence_staff_may(text);
--   drop trigger if exists transfer_evidence_purge_photo on public.transfer_evidence;
--   drop function if exists public.transfer_evidence_queue_photo();
--   drop index if exists public.payment_references_code_key;
--   -- Before dropping the tables: delete the R2 objects named by transfer_evidence.photo_key and transfer_evidence_purge_queue.photo_key.
--   drop table if exists public.transfer_evidence_purge_queue;
--   -- Before dropping the table: delete the R2 objects its photo_key column names (private/transfer-evidence/...).
--   drop table if exists public.transfer_evidence;
--   The wider format checks may stay (they accept the old form). Narrowing them back is possible only once no
--   reference in the new form exists; "Pagar" sessions switched on while this was live may have no reference.
--
-- Rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

set local lock_timeout = '5s';

do $guard$
declare
  v_def text;
begin
  if to_regclass('public.payment_references') is null
     or to_regprocedure('public.transfer_reference_new(text, text, uuid)') is null
     or to_regprocedure('public.transfer_request_reference_claim()') is null then
    raise exception 'apply 20261106160300_payment_references.sql and 20261106170000_transfer_references_named.sql first';
  end if;
  v_def := pg_get_functiondef(to_regprocedure('public.transfer_reference_new(text, text, uuid)'));
  if position('-- 20261106170400: the stamp' in v_def) = 0 and not (
       position('select nullif(btrim(p.full_name), '''') into v_full_name from public.profiles p where p.id = p_user_id;' in v_def) > 0
       and position('|| ''-'' || upper(substr(replace(gen_random_uuid()::text, ''-'', ''''), 1, case when v_name is null then 8 else 6 end));' in v_def) > 0
       and position('insert into public.payment_references (reference, source, user_id, full_name)' in v_def) > 0) then
    raise exception 'refusing to replace it: transfer_reference_new(text, text, uuid) changed since 20261106170000';
  end if;
  v_def := pg_get_functiondef(to_regprocedure('public.transfer_request_reference_claim()'));
  if position('-- 20261106170400: "Pagar"' in v_def) = 0 and not (
       position('new.reference := coalesce(v_existing, public.transfer_reference_new(''HP'', ''ai_subscription_requests'', new.user_id));' in v_def) > 0
       and position('new.reference := coalesce(v_existing, public.transfer_reference_new(''HK'', ''ai_credit_purchase_requests'', new.user_id));' in v_def) > 0
       and position('new.reference := public.transfer_reference_new(''HT'', ''payment_assistance_sessions'', new.user_id);' in v_def) > 0
       and position('new.reference := public.transfer_reference_new(''HA'', ''ad_manual_deposits'', new.requested_by);' in v_def) > 0) then
    raise exception 'refusing to replace it: transfer_request_reference_claim() changed since 20261106170000';
  end if;
  if to_regprocedure('public.transfer_reference_name(text)') is null then
    raise exception 'apply 20261106170000_transfer_references_named.sql first';
  end if;
  v_def := pg_get_functiondef(to_regprocedure('public.transfer_reference_name(text)'));
  if position('-- 20261106170400: the whole name' in v_def) = 0 and not (
       position('v_out := left(v_word, 20);' in v_def) > 0
       and position('elsif char_length(v_out) + 1 + char_length(v_word) <= 20 then' in v_def) > 0) then
    raise exception 'refusing to replace it: transfer_reference_name(text) changed since 20261106170000';
  end if;
end
$guard$;

-- ---------------------------------------------------------------------------
-- 0. What this file replaces, kept for the rollback (the first application's definitions only)
-- ---------------------------------------------------------------------------
create table if not exists public.fin_rollback_20261106170400 (
  name text primary key,
  definition text not null,
  saved_at timestamptz not null default now()
);
alter table public.fin_rollback_20261106170400 enable row level security;
revoke all on public.fin_rollback_20261106170400 from public, anon, authenticated, service_role;
insert into public.fin_rollback_20261106170400 (name, definition)
select x.name, pg_get_functiondef(x.oid) from (values
  ('transfer_reference_new(text, text, uuid)', to_regprocedure('public.transfer_reference_new(text, text, uuid)')),
  ('transfer_request_reference_claim()', to_regprocedure('public.transfer_request_reference_claim()')),
  ('transfer_reference_name(text)', to_regprocedure('public.transfer_reference_name(text)'))
) as x(name, oid)
where x.oid is not null and position('20261106170400' in pg_get_functiondef(x.oid)) = 0
on conflict (name) do nothing;

-- ---------------------------------------------------------------------------
-- 1. The evidence
-- ---------------------------------------------------------------------------
create table if not exists public.transfer_evidence (
  id uuid primary key default gen_random_uuid(),
  -- The member's evidence goes with their account (account_delete_self and the admin's deletion both remove the
  -- profile, and this cascades); the member's R2 folder is purged by the Worker's account deletion.
  user_id uuid not null references public.profiles(id) on delete cascade,
  -- The product it was recorded for: the reference prefix it may stamp.
  purpose text not null check (purpose in ('HP', 'HK', 'HT', 'HA', 'HB', 'HC')),
  created_at timestamptz not null default now(),
  latitude numeric(8, 4) check (latitude is null or latitude between -90 and 90),
  longitude numeric(8, 4) check (longitude is null or longitude between -180 and 180),
  accuracy_m numeric(10, 1) check (accuracy_m is null or accuracy_m between 0 and 100000),
  located_at timestamptz,
  photo_key text check (photo_key is null or photo_key ~ '^private/transfer-evidence/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|webp)$'),
  photo_taken_at timestamptz,
  photo_deleted_at timestamptz,
  photo_deleted_by uuid,
  photo_delete_reason text check (photo_delete_reason is null or photo_delete_reason in ('staff', 'retention')),
  -- When it stamped a reference, which, and the registry source of that reference.
  used_at timestamptz,
  reference text,
  source text,
  -- What the Worker saw of the request that recorded it.
  network_country text check (network_country is null or network_country ~ '^[A-Z]{2}$'),
  user_agent text check (user_agent is null or char_length(user_agent) <= 400),
  constraint transfer_evidence_location_pair check ((latitude is null) = (longitude is null)),
  constraint transfer_evidence_something check (photo_key is not null or latitude is not null or photo_deleted_at is not null),
  constraint transfer_evidence_used check ((used_at is null) = (reference is null) and (reference is null) = (source is null)),
  constraint transfer_evidence_deleted check ((photo_deleted_at is null) = (photo_delete_reason is null))
);
create unique index if not exists transfer_evidence_reference_key on public.transfer_evidence (reference) where reference is not null;
create index if not exists transfer_evidence_unused_idx on public.transfer_evidence (user_id, purpose, created_at desc) where used_at is null;
create index if not exists transfer_evidence_photo_idx on public.transfer_evidence (created_at) where photo_key is not null;
alter table public.transfer_evidence enable row level security;
revoke all on public.transfer_evidence from public, anon, authenticated, service_role;
comment on table public.transfer_evidence is
  'Bank-transfer evidence (20261106170400): the location, time and selfie HIMMIH TRIP recorded on the member''s device just before a transfer request. Reached only through the transfer_evidence_* definer functions; the selfie is deleted 90 days after the request is resolved and at most 180 days after it was taken; evidence no request used goes after 24 hours.';

-- The selfie of evidence that is deleted — the member's account went (the admin's deletion and account_delete_self both
-- remove the profile, which cascades here) — must still leave R2: its key is queued, and the retention job takes the
-- queue first. RLS on, no grant to any client role; reached only through the functions below.
create table if not exists public.transfer_evidence_purge_queue (
  id uuid primary key default gen_random_uuid(),
  photo_key text not null check (photo_key ~ '^private/transfer-evidence/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|webp)$'),
  queued_at timestamptz not null default now()
);
alter table public.transfer_evidence_purge_queue enable row level security;
revoke all on public.transfer_evidence_purge_queue from public, anon, authenticated, service_role;
create or replace function public.transfer_evidence_queue_photo()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if old.photo_key is not null then
    insert into public.transfer_evidence_purge_queue (photo_key) values (old.photo_key);
  end if;
  return old;
end;
$$;
revoke all on function public.transfer_evidence_queue_photo() from public, anon, authenticated, service_role;
drop trigger if exists transfer_evidence_purge_photo on public.transfer_evidence;
create trigger transfer_evidence_purge_photo
  before delete on public.transfer_evidence
  for each row execute function public.transfer_evidence_queue_photo();

-- ---------------------------------------------------------------------------
-- 2. The format of every reference: the old one, or with the stamp (and the location)
-- ---------------------------------------------------------------------------
alter table public.payment_references drop constraint if exists payment_references_format;
alter table public.payment_references add constraint payment_references_format
  check (reference ~ '^H[ABCKPT]((-[A-Z]+)*-[0-9A-Z]{6,8}|-[0-9A-Z]{6,8}(-[A-Z]+)*-[0-9]{14}([NS][0-9]{6}[EW][0-9]{7})?)$' and char_length(reference) <= 140);
-- In the new form PREFIX-CODE alone must name one request (a bank line cut at 18–35 characters keeps only that): the code is
-- unique per prefix, and a repeated draw in transfer_reference_new() is one more retry. The forms issued before are not held to it.
create unique index if not exists payment_references_code_key
  on public.payment_references ((split_part(reference, '-', 1)), (split_part(reference, '-', 2)))
  where reference ~ '^H[ABCKPT]-[0-9A-Z]{6,8}(-[A-Z]+)*-[0-9]{14}';

do $checks$
declare
  -- Already issued: PREFIX(-NAME)-CODE (160300, 170000). From here: PREFIX-CODE(-NAME)-STAMP.
  v_tail constant text := '((-[A-Z]+)*-[0-9A-Z]{6,8}|-[0-9A-Z]{6,8}(-[A-Z]+)*-[0-9]{14}([NS][0-9]{6}[EW][0-9]{7})?)$';
  v_table text;
  v_name text;
  v_prefix text;
begin
  foreach v_table in array array['business_plan_requests', 'business_credit_requests', 'ad_manual_deposits',
                                 'ai_subscription_requests', 'ai_credit_purchase_requests', 'payment_assistance_sessions',
                                 'payment_claims'] loop
    continue when to_regclass(format('public.%I', v_table)) is null;
    -- The reference checks, looked up rather than assumed (the first ones were unnamed).
    for v_name in
      select c.conname from pg_constraint c
       where c.conrelid = format('public.%I', v_table)::regclass and c.contype = 'c'
         and pg_get_constraintdef(c.oid) like '%reference%~%'
    loop
      execute format('alter table public.%I drop constraint %I', v_table, v_name);
    end loop;
    v_prefix := case v_table
      when 'business_plan_requests' then 'HB' when 'business_credit_requests' then 'HC' when 'ad_manual_deposits' then 'HA'
      when 'ai_subscription_requests' then 'HP' when 'ai_credit_purchase_requests' then 'HK' when 'payment_assistance_sessions' then 'HT'
      else 'H[KPT]' end;
    if v_table in ('business_plan_requests', 'business_credit_requests', 'ad_manual_deposits') then
      execute format('alter table public.%I add constraint %I check (reference ~ %L)',
        v_table, v_table || '_reference_format', '^' || v_prefix || v_tail);
    else
      execute format('alter table public.%I add constraint %I check (reference is null or reference ~ %L)',
        v_table, v_table || '_reference_format', '^' || v_prefix || v_tail);
    end if;
  end loop;
end
$checks$;

-- ---------------------------------------------------------------------------
-- 3. The generator: the complete name, the stamp, and the member's evidence
-- ---------------------------------------------------------------------------

/**
 * The name part of a reference: the member's complete name — capitals without accents, letters only, every word in
 * order, joined by "-". NULL when the name has no letter at all. Only a name beyond 100 letters keeps its first whole
 * words up to 100 (a first word longer than that is cut), so the reference stays within a bank's 140 characters.
 */
create or replace function public.transfer_reference_name(p_full_name text)
returns text language plpgsql immutable security definer
set search_path = pg_catalog, public
as $$
declare
  -- 20261106170400: the whole name (the 20-letter cut of 20261106170000 is gone).
  v_max constant integer := 100;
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
      v_out := left(v_word, v_max);
    elsif char_length(v_out) + 1 + char_length(v_word) <= v_max then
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
 * Claims a new reference for one kind of request, made for the member who asked, and returns it: prefix, a random
 * code, their complete name, the moment (UTC, to the second) with the location HIMMIH TRIP recorded on their device
 * when there is one (HK-7F3K2Q-MARIA-SANTOS-20261106153045S088383E0132344). The prefix must match the table. Without a
 * name the code is longer (HK-7F3K2Q9A-20261106153045). Collisions are retried; the caller's transaction owns the
 * claim, and the evidence it stamps.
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
  v_evidence_id uuid;
  v_latitude numeric;
  v_longitude numeric;
  v_stamp text;
  v_reference text;
  v_attempt integer := 0;
begin
  if v_expected is null or p_source is null or v_expected <> p_source then
    raise exception 'payment reference: unknown prefix % for %', coalesce(p_prefix, 'null'), coalesce(p_source, 'null')
      using errcode = '22023';
  end if;
  select nullif(btrim(p.full_name), '') into v_full_name from public.profiles p where p.id = p_user_id;
  v_name := public.transfer_reference_name(v_full_name);
  -- 20261106170400: the stamp. The member's freshest evidence for this product that no reference used yet, recorded
  -- in the last 15 minutes; locked, so two requests at once cannot both take it.
  select e.id, e.latitude, e.longitude into v_evidence_id, v_latitude, v_longitude
    from public.transfer_evidence e
   where e.user_id = p_user_id and e.purpose = p_prefix and e.used_at is null
     and e.created_at >= now() - interval '15 minutes'
   order by e.created_at desc, e.id
   limit 1
   for update skip locked;
  v_stamp := to_char(now() at time zone 'UTC', 'YYYYMMDDHH24MISS')
    || case when v_latitude is null then '' else
         case when v_latitude < 0 then 'S' else 'N' end || lpad((round(abs(v_latitude) * 10000))::bigint::text, 6, '0')
         || case when v_longitude < 0 then 'W' else 'E' end || lpad((round(abs(v_longitude) * 10000))::bigint::text, 7, '0')
       end;
  loop
    v_attempt := v_attempt + 1;
    -- The code right after the prefix (the owner, 2026-11-06): a bank that cuts the description at 18–35 characters still
    -- keeps PREFIX-CODE, which alone finds the request.
    v_reference := p_prefix
      || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, case when v_name is null then 8 else 6 end))
      || coalesce('-' || v_name, '')
      || '-' || v_stamp;
    begin
      insert into public.payment_references (reference, source, user_id, full_name)
      values (v_reference, p_source, p_user_id, v_full_name);
      exit;
    exception when unique_violation then
      if v_attempt >= 5 then
        raise;
      end if;
    end;
  end loop;
  if v_evidence_id is not null then
    update public.transfer_evidence set used_at = now(), reference = v_reference, source = p_source where id = v_evidence_id;
  end if;
  return v_reference;
end;
$$;
revoke all on function public.transfer_reference_new(text, text, uuid) from public, anon, authenticated, service_role;

/**
 * The reference a new request row takes, for the tables whose rows are made by functions that do not know about
 * references (HP, HK, HA) or are switched on and off (HT). A waiting plan or pack keeps its reference when the
 * member changes it (the upsert never reaches a new row). "Pagar" asks for a new payment each time it is switched
 * on: its reference is cleared then and claimed by the member's own screen (transfer_open_payment_references).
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
    -- 20261106170400: "Pagar" switched on asks for a new payment. The member is not there yet, so nothing is claimed
    -- here: their screen claims it once HIMMIH TRIP has recorded their evidence.
    if new.active and (tg_op = 'INSERT' or old.active is distinct from true) then
      new.reference := null;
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

/**
 * What the member writes on the transfer (fin_my_payment_references) — and, with p_claim_payment, first the reference
 * of the payment "Pagar" asks for when it has none yet: claimed now that the member is here, stamped with the
 * evidence HIMMIH TRIP has just recorded. Asking again changes nothing.
 */
create or replace function public.transfer_open_payment_references(p_claim_payment boolean default false)
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_reference text;
  v_found boolean;
begin
  if v_uid is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if coalesce(p_claim_payment, false) then
    select s.reference, true into v_reference, v_found from public.payment_assistance_sessions s
     where s.user_id = v_uid and s.active
     for update;
    if v_found and v_reference is null then
      update public.payment_assistance_sessions
         set reference = public.transfer_reference_new('HT', 'payment_assistance_sessions', v_uid), updated_at = now()
       where user_id = v_uid;
    end if;
  end if;
  return public.fin_my_payment_references();
end;
$$;
revoke all on function public.transfer_open_payment_references(boolean) from public, anon, authenticated;
grant execute on function public.transfer_open_payment_references(boolean) to authenticated;

-- What was switched on before this file and still has no reference waits for the member's screen; what has one keeps it.

-- ---------------------------------------------------------------------------
-- 4. Recording (the Worker only)
-- ---------------------------------------------------------------------------

/**
 * Records what HIMMIH TRIP took on the member's device. Called by the Worker (service_role) right after it measured
 * and stored the selfie, with the member taken from the verified session. Coordinates are kept to 4 decimals (about
 * 10 m); a key must be the member's own private transfer-evidence object; at most 20 records an hour per member.
 */
create or replace function public.transfer_evidence_record(
  p_user_id uuid,
  p_purpose text,
  p_photo_key text,
  p_photo_taken_at timestamptz,
  p_latitude numeric,
  p_longitude numeric,
  p_accuracy_m numeric,
  p_located_at timestamptz,
  p_network_country text,
  p_user_agent text
)
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  v_created timestamptz;
  v_key text := nullif(btrim(coalesce(p_photo_key, '')), '');
  v_has_location boolean := p_latitude is not null and p_longitude is not null;
begin
  if p_user_id is null or not exists (select 1 from public.profiles p where p.id = p_user_id) then
    raise exception 'transfer evidence: unknown member' using errcode = '42501';
  end if;
  if p_purpose is null or p_purpose not in ('HP', 'HK', 'HT', 'HA', 'HB', 'HC') then
    raise exception 'transfer evidence: unknown purpose' using errcode = '22023';
  end if;
  if v_key is not null and v_key !~ ('^private/transfer-evidence/' || p_user_id::text || '/[0-9a-f-]{36}\.(jpg|webp)$') then
    raise exception 'transfer evidence: the photo is not the member''s own' using errcode = '42501';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
     or (v_has_location and (p_latitude not between -90 and 90 or p_longitude not between -180 and 180))
     or (p_accuracy_m is not null and (p_accuracy_m < 0 or p_accuracy_m > 100000)) then
    raise exception 'transfer evidence: invalid location' using errcode = '22023';
  end if;
  if v_key is null and not v_has_location then
    raise exception 'transfer evidence: nothing to record' using errcode = '22023';
  end if;
  if (p_photo_taken_at is not null and (p_photo_taken_at > now() + interval '5 minutes' or p_photo_taken_at < now() - interval '1 hour'))
     or (p_located_at is not null and (p_located_at > now() + interval '5 minutes' or p_located_at < now() - interval '1 hour')) then
    raise exception 'transfer evidence: invalid time' using errcode = '22023';
  end if;
  if (select count(*) from public.transfer_evidence e
       where e.user_id = p_user_id and e.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'transfer evidence: too many records' using errcode = '54000';
  end if;

  insert into public.transfer_evidence (user_id, purpose, latitude, longitude, accuracy_m, located_at, photo_key, photo_taken_at,
                                        network_country, user_agent)
  values (p_user_id, p_purpose,
          case when v_has_location then round(p_latitude, 4) end,
          case when v_has_location then round(p_longitude, 4) end,
          case when v_has_location then round(p_accuracy_m, 1) end,
          case when v_has_location then coalesce(p_located_at, now()) end,
          v_key,
          case when v_key is not null then coalesce(p_photo_taken_at, now()) end,
          case when upper(btrim(coalesce(p_network_country, ''))) ~ '^[A-Z]{2}$' then upper(btrim(p_network_country)) end,
          nullif(left(btrim(coalesce(p_user_agent, '')), 400), ''))
  returning id, created_at into v_id, v_created;
  return jsonb_build_object('id', v_id, 'created_at', v_created, 'has_photo', v_key is not null, 'has_location', v_has_location);
end;
$$;
revoke all on function public.transfer_evidence_record(uuid, text, text, timestamptz, numeric, numeric, numeric, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.transfer_evidence_record(uuid, text, text, timestamptz, numeric, numeric, numeric, timestamptz, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 5. Staff: who may see a reference's evidence, who may delete a selfie, and the record of it
-- ---------------------------------------------------------------------------

/** Whether the caller is staff of the product a reference belongs to (by its registry source): who may SEE it. */
create or replace function public.transfer_evidence_staff_may(p_source text)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_ok boolean := false;
begin
  if auth.uid() is null then
    return false;
  end if;
  -- Each product's own staff test, when that product is in this database.
  if p_source in ('ai_subscription_requests', 'ai_credit_purchase_requests', 'payment_assistance_sessions') then
    if to_regprocedure('public.ai_can_manage()') is not null then
      execute 'select public.ai_can_manage()' into v_ok;
    end if;
    if not coalesce(v_ok, false) and to_regprocedure('public.fin_can_view()') is not null then
      execute 'select public.fin_can_view()' into v_ok;
    end if;
  elsif p_source = 'ad_manual_deposits' then
    if to_regprocedure('public.ads_is_staff()') is not null then
      execute 'select public.ads_is_staff()' into v_ok;
    end if;
  elsif p_source in ('business_plan_requests', 'business_credit_requests') then
    if to_regprocedure('public.business_is_staff()') is not null then
      execute 'select public.business_is_staff()' into v_ok;
    end if;
  end if;
  return coalesce(v_ok, false);
end;
$$;
revoke all on function public.transfer_evidence_staff_may(text) from public, anon, authenticated, service_role;

/**
 * Whether the caller may DELETE a selfie of that product: managing rights, not viewing ones — HIMMIH TRIP's queues:
 * is_admin(), fin_can_manage() or ai_can_manage(); HIMMIH Ads: an Ads admin; HIMMIH Business: a Business admin.
 */
create or replace function public.transfer_evidence_staff_may_manage(p_source text)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_ok boolean := false;
  v_fn text;
  v_candidates text[];
begin
  if auth.uid() is null then
    return false;
  end if;
  v_candidates := case
    when p_source in ('ai_subscription_requests', 'ai_credit_purchase_requests', 'payment_assistance_sessions')
      then array['is_admin', 'fin_can_manage', 'ai_can_manage']
    when p_source = 'ad_manual_deposits' then array['ads_is_admin']
    when p_source in ('business_plan_requests', 'business_credit_requests') then array['business_is_admin']
    else array[]::text[] end;
  foreach v_fn in array v_candidates loop
    if to_regprocedure(format('public.%I()', v_fn)) is not null then
      execute format('select public.%I()', v_fn) into v_ok;
      exit when coalesce(v_ok, false);
    end if;
  end loop;
  return coalesce(v_ok, false);
end;
$$;
revoke all on function public.transfer_evidence_staff_may_manage(text) from public, anon, authenticated, service_role;

/**
 * One line in the platform's STAFF audit log (fin_audit → financial_audit_logs, read by finance staff only), never in a
 * log the customer's own people read (the Ads account's or the organization's): who saw or deleted which evidence.
 * Where this database has no fin_audit (the Ads and Business test databases) nothing is written.
 */
create or replace function public.transfer_evidence_audit(p_action text, p_evidence_id uuid, p_metadata jsonb)
returns void language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
begin
  if to_regprocedure('public.fin_audit(text, text, uuid, jsonb)') is not null then
    execute 'select public.fin_audit($1, $2, $3, $4)' using p_action, 'transfer_evidence', p_evidence_id, coalesce(p_metadata, '{}'::jsonb);
  end if;
end;
$$;
revoke all on function public.transfer_evidence_audit(text, uuid, jsonb) from public, anon, authenticated, service_role;

/**
 * The evidence of the references a staff queue shows (at most 200), among the given products' sources: when and where,
 * how precise, whether there is a selfie, whether it was deleted and whether the caller may delete it — never the key.
 * Only references of products the caller is staff of. ONE staff audit line per listing, naming what was shown. A
 * reference without evidence is absent. Internal: each product's queue has its own entry point below.
 */
create or replace function public.transfer_evidence_list(p_references text[], p_sources text[])
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_items jsonb := '[]'::jsonb;
  v_shown uuid[] := '{}';
  r record;
begin
  if p_references is null or cardinality(p_references) > 200 then
    raise exception 'transfer evidence: up to 200 references' using errcode = '22023';
  end if;
  for r in
    select e.* from public.transfer_evidence e
     where e.reference = any (select distinct upper(btrim(x)) from unnest(p_references) x where x is not null)
       and e.source = any (p_sources)
     order by e.created_at
  loop
    continue when not public.transfer_evidence_staff_may(r.source);
    v_items := v_items || jsonb_build_object(
      'id', r.id, 'reference', r.reference, 'purpose', r.purpose, 'created_at', r.created_at,
      'latitude', r.latitude, 'longitude', r.longitude, 'accuracy_m', r.accuracy_m, 'located_at', r.located_at,
      'has_photo', r.photo_key is not null and r.photo_deleted_at is null, 'photo_taken_at', r.photo_taken_at,
      'photo_deleted_at', r.photo_deleted_at, 'photo_delete_reason', r.photo_delete_reason,
      'used_at', r.used_at, 'network_country', r.network_country,
      'can_delete', public.transfer_evidence_staff_may_manage(r.source));
    v_shown := v_shown || r.id;
  end loop;
  if cardinality(v_shown) > 0 then
    perform public.transfer_evidence_audit('transfer_evidence.listed', null,
      jsonb_build_object('count', cardinality(v_shown), 'evidence', to_jsonb(v_shown)));
  end if;
  return v_items;
end;
$$;
revoke all on function public.transfer_evidence_list(text[], text[]) from public, anon, authenticated, service_role;

/** HIMMIH TRIP's queues (plans, packs, "Já paguei"): HP-, HK- and HT- references, for ai_can_manage() or fin_can_view(). */
create or replace function public.transfer_evidence_staff_list(p_references text[])
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.transfer_evidence_staff_may('ai_subscription_requests') then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  return public.transfer_evidence_list(p_references,
    array['ai_subscription_requests', 'ai_credit_purchase_requests', 'payment_assistance_sessions']);
end;
$$;
revoke all on function public.transfer_evidence_staff_list(text[]) from public, anon, authenticated;
grant execute on function public.transfer_evidence_staff_list(text[]) to authenticated;

/**
 * The admin's user page: the member's bank-transfer evidence beside their compliance photos (the 50 most recent that
 * stamped a reference), only of the products the caller is staff of.
 */
create or replace function public.transfer_evidence_for_member(p_user_id uuid)
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_references text[];
begin
  if not (public.transfer_evidence_staff_may('ai_subscription_requests')
          or public.transfer_evidence_staff_may('ad_manual_deposits')
          or public.transfer_evidence_staff_may('business_plan_requests')) then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  select coalesce(array_agg(x.reference), '{}') into v_references from (
    select e.reference from public.transfer_evidence e
     where e.user_id = p_user_id and e.reference is not null
     order by e.created_at desc limit 50) x;
  return public.transfer_evidence_list(v_references,
    array['ai_subscription_requests', 'ai_credit_purchase_requests', 'payment_assistance_sessions',
          'ad_manual_deposits', 'business_plan_requests', 'business_credit_requests']);
end;
$fn$;
revoke all on function public.transfer_evidence_for_member(uuid) from public, anon, authenticated;
grant execute on function public.transfer_evidence_for_member(uuid) to authenticated;

-- HIMMIH Ads' and HIMMIH Business' queues each have an entry point in their own namespace (their gateways reach only
-- ads_* and business_* functions), created where that product is in the database.
do $products$
begin
  if to_regprocedure('public.ads_admin_require(boolean)') is not null then
    execute $fn$
      /** HIMMIH Ads' bank-transfer queue: the evidence of HA- references, for Ads staff. */
      create or replace function public.ads_admin_transfer_evidence(p_references text[])
      returns jsonb language plpgsql volatile security definer
      set search_path = pg_catalog, public
      as $body$
      begin
        perform public.ads_admin_require(false);
        return public.transfer_evidence_list(p_references, array['ad_manual_deposits']);
      end;
      $body$
    $fn$;
    revoke all on function public.ads_admin_transfer_evidence(text[]) from public, anon, authenticated;
    grant execute on function public.ads_admin_transfer_evidence(text[]) to authenticated;
  end if;
  if to_regprocedure('public.business_require_staff(boolean)') is not null then
    execute $fn$
      /** HIMMIH Business' plan and Panfilo.ai credit queues: the evidence of HB- and HC- references, for Business staff. */
      create or replace function public.business_admin_transfer_evidence(p_references text[])
      returns jsonb language plpgsql volatile security definer
      set search_path = pg_catalog, public
      as $body$
      begin
        perform public.business_require_staff(false);
        return public.transfer_evidence_list(p_references, array['business_plan_requests', 'business_credit_requests']);
      end;
      $body$
    $fn$;
    revoke all on function public.business_admin_transfer_evidence(text[]) from public, anon, authenticated;
    grant execute on function public.business_admin_transfer_evidence(text[]) to authenticated;
  end if;
end
$products$;

/** The selfie's key, for the Worker that streams it to the staff member asking — recorded in the staff audit log. */
create or replace function public.transfer_evidence_photo_key(p_evidence_id uuid)
returns text language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  r public.transfer_evidence%rowtype;
begin
  select * into r from public.transfer_evidence e where e.id = p_evidence_id and e.reference is not null;
  if not found or not public.transfer_evidence_staff_may(r.source) then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if r.photo_key is null or r.photo_deleted_at is not null then
    raise exception 'transfer evidence: no selfie' using errcode = 'P0002';
  end if;
  perform public.transfer_evidence_audit('transfer_evidence.photo_viewed', r.id, jsonb_build_object('source', r.source));
  return r.photo_key;
end;
$$;
revoke all on function public.transfer_evidence_photo_key(uuid) from public, anon, authenticated;
grant execute on function public.transfer_evidence_photo_key(uuid) to authenticated;

/**
 * A staff member who may manage that product deletes a selfie: marked deleted now (it is never shown again) and its key
 * handed back to the Worker, which deletes the object; the location and the times stay with the payment. Recorded in
 * the staff audit log.
 */
create or replace function public.transfer_evidence_delete_photo(p_evidence_id uuid)
returns text language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  r public.transfer_evidence%rowtype;
begin
  select * into r from public.transfer_evidence e where e.id = p_evidence_id and e.reference is not null for update;
  if not found or not public.transfer_evidence_staff_may_manage(r.source) then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  if r.photo_key is null or r.photo_deleted_at is not null then
    raise exception 'transfer evidence: no selfie' using errcode = 'P0002';
  end if;
  update public.transfer_evidence
     set photo_deleted_at = now(), photo_deleted_by = auth.uid(), photo_delete_reason = 'staff'
   where id = r.id;
  perform public.transfer_evidence_audit('transfer_evidence.photo_deleted', r.id, jsonb_build_object('source', r.source));
  return r.photo_key;
end;
$$;
revoke all on function public.transfer_evidence_delete_photo(uuid) from public, anon, authenticated;
grant execute on function public.transfer_evidence_delete_photo(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Retention (the Worker's cron)
-- ---------------------------------------------------------------------------

/**
 * What is due, in SQL and in the order it fell due, at most p_limit. FIRST the selfies of evidence rows that were
 * deleted (the member's account went: transfer_evidence_purge_queue, filled by the BEFORE DELETE trigger), then the
 * selfies already marked deleted whose object is still in R2, then: the evidence no request used within 24 hours
 * (deleted entirely: the row, and its selfie), the selfie of a request resolved 90 days ago (confirmed, rejected,
 * cancelled or expired; a request that no longer exists counts from when the evidence was used), and every selfie 180
 * days after it was taken, even when its request is still open. Due selfies are marked deleted ('retention') and handed
 * back; due rows without a selfie are deleted here. The Worker deletes each object and then calls
 * transfer_evidence_forget_keys with the ids it was given. Only rows that are due are ever selected, so nothing old and
 * not yet due can fill a batch.
 */
create or replace function public.transfer_evidence_purge_due(p_limit integer default 100)
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  v_items jsonb := '[]'::jsonb;
  v_count integer := 0;
  v_parts text[] := '{}';
  v_resolved text;
  v_done integer;
  r record;
begin
  -- Selfies of evidence that no longer exists (the member's account was deleted): the queue, oldest first.
  for r in
    select q.id, q.photo_key from public.transfer_evidence_purge_queue q
     order by q.queued_at
     limit v_limit
  loop
    v_items := v_items || jsonb_build_object('id', r.id, 'key', r.photo_key);
    v_count := v_count + 1;
  end loop;

  -- Selfies already marked deleted whose object is still in R2 (a staff deletion, or a run cut short).
  for r in
    select e.id, e.photo_key from public.transfer_evidence e
     where e.photo_key is not null and e.photo_deleted_at is not null
     order by e.photo_deleted_at
     limit greatest(v_limit - v_count, 0)
  loop
    v_items := v_items || jsonb_build_object('id', r.id, 'key', r.photo_key);
    v_count := v_count + 1;
  end loop;

  -- When each request was resolved (NULL while open), from the products in this database.
  if to_regclass('public.ai_subscription_requests') is not null then
    v_parts := v_parts || 'select reference, case when status <> ''pending'' then coalesce(handled_at, updated_at) end from public.ai_subscription_requests'::text;
  end if;
  if to_regclass('public.ai_credit_purchase_requests') is not null then
    v_parts := v_parts || 'select reference, case when status <> ''pending'' then coalesce(handled_at, updated_at) end from public.ai_credit_purchase_requests'::text;
  end if;
  if to_regclass('public.ad_manual_deposits') is not null then
    v_parts := v_parts || 'select reference, case when status <> ''PENDING'' then coalesce(handled_at, updated_at) end from public.ad_manual_deposits'::text;
  end if;
  if to_regclass('public.business_plan_requests') is not null then
    v_parts := v_parts || 'select reference, case when status <> ''pending'' then coalesce(reviewed_at, created_at) end from public.business_plan_requests'::text;
  end if;
  if to_regclass('public.business_credit_requests') is not null then
    v_parts := v_parts || 'select reference, case when status <> ''pending'' then coalesce(reviewed_at, created_at) end from public.business_credit_requests'::text;
  end if;
  if to_regclass('public.payment_assistance_sessions') is not null then
    -- One "Pagar" switch per member: open while on with this reference; switched off, ended then; switched on again for
    -- another payment, ended no later than that.
    v_parts := v_parts || ('select pr.reference, case when s.reference = pr.reference then case when s.active then null else coalesce(s.deactivated_at, s.updated_at) end else s.activated_at end '
      || 'from public.payment_references pr join public.payment_assistance_sessions s on s.user_id = pr.user_id where pr.source = ''payment_assistance_sessions''');
  end if;
  v_resolved := coalesce(nullif(array_to_string(v_parts, ' union all '), ''), 'select null::text, null::timestamptz where false');

  for r in execute format($q$
    with resolved(reference, resolved_at) as (%s),
    due as (
      select e.id, e.photo_key, e.reference is null as unused,
             case when e.reference is null then e.created_at + interval '24 hours'
                  else least(coalesce(e.photo_taken_at, e.created_at) + interval '180 days',
                             (case when x.reference is null then e.used_at else x.resolved_at end) + interval '90 days')
             end as due_at
        from public.transfer_evidence e
        left join resolved x on x.reference = e.reference
       where e.photo_deleted_at is null and (e.reference is null or e.photo_key is not null)
    )
    select id, photo_key, unused from due where due_at <= now() order by due_at limit $1 $q$, v_resolved)
    using greatest(v_limit - v_count, 0)
  loop
    if r.photo_key is null then
      -- Unused evidence without a selfie: nothing in R2, the row goes now.
      delete from public.transfer_evidence where id = r.id and reference is null and photo_key is null;
      continue;
    end if;
    update public.transfer_evidence set photo_deleted_at = now(), photo_delete_reason = 'retention'
     where id = r.id and photo_deleted_at is null;
    get diagnostics v_done = row_count;
    continue when v_done = 0;
    v_items := v_items || jsonb_build_object('id', r.id, 'key', r.photo_key);
    v_count := v_count + 1;
  end loop;
  return v_items;
end;
$$;
revoke all on function public.transfer_evidence_purge_due(integer) from public, anon, authenticated;
grant execute on function public.transfer_evidence_purge_due(integer) to service_role;

/**
 * After the Worker deleted the objects: the queue rows of deleted accounts go, the keys of selfies marked deleted are
 * forgotten, and evidence no request ever used is deleted entirely. Answers how many keys were cleared.
 */
create or replace function public.transfer_evidence_forget_keys(p_ids uuid[])
returns integer language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
  v_queued integer;
begin
  if p_ids is null or cardinality(p_ids) > 500 then
    raise exception 'transfer evidence: up to 500 ids' using errcode = '22023';
  end if;
  delete from public.transfer_evidence_purge_queue where id = any (p_ids);
  get diagnostics v_queued = row_count;
  update public.transfer_evidence set photo_key = null
   where id = any (p_ids) and photo_deleted_at is not null and photo_key is not null;
  get diagnostics v_count = row_count;
  delete from public.transfer_evidence where id = any (p_ids) and reference is null and photo_key is null;
  return v_count + v_queued;
end;
$$;
revoke all on function public.transfer_evidence_forget_keys(uuid[]) from public, anon, authenticated;
grant execute on function public.transfer_evidence_forget_keys(uuid[]) to service_role;

notify pgrst, 'reload schema';
