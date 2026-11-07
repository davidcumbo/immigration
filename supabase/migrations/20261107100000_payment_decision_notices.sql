-- HIMMIH TRIP — the member is told every time staff approve or reject a payment request
-- (owner, 2026-11-07: "Sempre que se rejeita ou aprova um pedido o usuário deve ser notificado (sem
-- pesar a plataforma)").
--
-- Before this migration HIMMIH Business already wrote a notice for its plan and credit decisions
-- (business_admin_review_plan_request / business_admin_review_credit_request); these four did not:
--
--   table                         decided by (unchanged here)                         notice type
--   ai_subscription_requests      ai_admin_activate_subscription / ai_admin_reject_request
--                                 pending → approved | rejected                      payment_plan_approved | _rejected
--   ai_credit_purchase_requests   ai_admin_fulfill_credit_purchase / ai_admin_reject_credit_request
--                                 pending → approved | rejected                      payment_credits_approved | _rejected
--   payment_claims                fin_verify_payment_claim / fin_reject_payment_claim
--                                 claimed → verified | rejected                      payment_claim_approved | _rejected
--   ad_manual_deposits            ads_admin_confirm_manual_deposit / ads_admin_reject_manual_deposit
--                                 PENDING → CONFIRMED | REJECTED                     payment_ad_deposit_approved | _rejected
--
-- Design — nothing that decides is touched (several of those functions are HandyPay's/finance's and
-- md5-guarded by other migrations):
--   1. notice_payment_decision(): the Portuguese title and text of a decision, from its data (plan name,
--      credits, amount, the HP-/HK-/HT-/HA- reference when there is one, the staff note of a rejection).
--      Pure; the triggers and the language suite build the text through the same function.
--   2. notify_payment_decision(): writes ONE row into public.notifications, in the shape every producer
--      uses (status 'sent', link_path, dedupe_key, ON CONFLICT DO NOTHING — exactly as
--      business_plan_notify does). The dedupe key is table:row:decision, so a decision applied again, or
--      the trigger firing twice, never writes a second notice. A notice never blocks a decision: if the
--      insert fails (a staff note the platform's text guard refuses, say) it is retried once without
--      the note, then given up with a WARNING — the decision itself always commits.
--   3. One AFTER UPDATE OF status trigger per table, FOR EACH ROW, WHEN the status really changed INTO a
--      decided state. A member's own cancel, the card flow's 'superseded', a refund, a plan change on a
--      waiting request, any update that keeps the status: the trigger does not even fire. Reads beyond
--      the row: the plan's name and the subscription's end (two primary-key lookups) for a plan
--      approval, the plan's name for a plan rejection; nothing for the other six. No HTTP, no pg_net, no
--      cron of its own. The insert fans out exactly like any other notification: the localisation
--      trigger (one catalogue scan), push only if the member has a phone and wants push for 'other', the
--      session-pulse statement trigger; e-mail stays 'skip'; notifications is not in the Realtime
--      publication (chat tables only, 20261005332000).
--   4. The en/fr/es/sw versions of every new text in notification_translations (20261106190200), so the
--      localisation trigger gives each reader their language. Only this migration's own types are
--      replaced, so running it again is harmless.
--
-- Links (link_path, opened in the app by NotificationsPage): plans and credits → /credits; a payment
-- claim → /messages?type=admin (the support conversation where "Pagar" / "Já paguei" live); an Ads
-- deposit → /ads-sso (the HIMMIH Ads entry the Settings product tile uses).
--
-- Every section runs only where its table exists (production has them all; each test runner its own
-- subset). The guard refuses — and changes nothing — when notifications or the catalogue are not the
-- shape this was written against.
--
-- ROLLBACK (as postgres, in one transaction):
--   drop trigger if exists payment_decision_notice on public.ai_subscription_requests;
--   drop trigger if exists payment_decision_notice on public.ai_credit_purchase_requests;
--   drop trigger if exists payment_decision_notice on public.payment_claims;
--   drop trigger if exists payment_decision_notice on public.ad_manual_deposits;
--   drop function if exists public.notify_payment_decision_plan(), public.notify_payment_decision_credits(),
--     public.notify_payment_decision_claim(), public.notify_payment_decision_ad_deposit(),
--     public.notify_payment_decision(uuid, text, text, text, text, text, text, text, text),
--     public.notice_payment_decision(text, text, text, text, text, text);
--   delete from public.notification_translations where type in ('payment_plan_approved', 'payment_plan_rejected',
--     'payment_credits_approved', 'payment_credits_rejected', 'payment_claim_approved', 'payment_claim_rejected',
--     'payment_ad_deposit_approved', 'payment_ad_deposit_rejected');
-- (The function names avoid the payment_ prefix on purpose: that namespace is the card core's, whose
-- suite pins every payment_% function as a security definer.)
-- Notices already written stay.
--
-- NOTE for later migrations: 20261106190200 replaces its catalogue whole (delete + insert). Applied
-- again AFTER this one it removes these rows; apply this one again after it.
--
-- Not applied by this commit: rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

set local lock_timeout = '5s';

do $guard$
declare
  v_cols text;
begin
  if to_regclass('public.notifications') is null then
    raise exception 'payment decision notices: public.notifications is missing';
  end if;
  select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || a.attnotnull::text, ',' order by a.attname)
    into v_cols
    from pg_attribute a
   where a.attrelid = 'public.notifications'::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname in ('user_id', 'type', 'title', 'content', 'status', 'link_path', 'dedupe_key');
  if v_cols is distinct from
     'content:text:false,dedupe_key:text:true,link_path:text:false,status:text:true,title:text:false,type:text:true,user_id:uuid:true' then
    raise exception 'payment decision notices: public.notifications is not the shape this migration was written against (%); refusing', v_cols;
  end if;
  if not exists (
    select 1 from pg_index i
     where i.indrelid = 'public.notifications'::regclass and i.indisunique and i.indnatts = 1
       and i.indkey[0] = (select attnum from pg_attribute where attrelid = 'public.notifications'::regclass and attname = 'dedupe_key')
  ) then
    raise exception 'payment decision notices: notifications.dedupe_key is not unique; refusing';
  end if;
  if to_regclass('public.notification_translations') is not null then
    select string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod), ',' order by a.attname)
      into v_cols
      from pg_attribute a
     where a.attrelid = 'public.notification_translations'::regclass and a.attnum > 0 and not a.attisdropped;
    if v_cols is distinct from 'field:text,lang:text,pattern:text,position:integer,template:text,type:text' then
      raise exception 'payment decision notices: notification_translations is not the shape of 20261106190200 (%); refusing', v_cols;
    end if;
  end if;
end
$guard$;

-- ---------------------------------------------------------------------------
-- 1. The texts
-- ---------------------------------------------------------------------------
-- p_kind: plan | credits | claim | ad_deposit. p_decision: approved | rejected.
-- p_subject: the plan's name, the number of credits, or the amount with its currency.
-- p_detail: the date the plan is active until (plan approvals only).
create or replace function public.notice_payment_decision(
  p_kind text, p_decision text, p_subject text, p_reference text, p_detail text, p_note text
)
returns table (type text, title text, content text)
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  v_ref text := nullif(btrim(coalesce(p_reference, '')), '');
  -- A staff note is one line in a notice.
  v_note text := nullif(btrim(regexp_replace(left(coalesce(p_note, ''), 300), '\s+', ' ', 'g')), '');
  v_paren text;
  v_tail text;
  v_subject text := coalesce(nullif(btrim(p_subject), ''), '?');
begin
  if p_decision not in ('approved', 'rejected') then
    return;
  end if;
  v_paren := case when v_ref is null then '' else ' (referência ' || v_ref || ')' end;
  type := 'payment_' || p_kind || '_' || p_decision;

  if p_kind = 'plan' and p_decision = 'approved' then
    title := 'Plano ' || v_subject || ' ativo';
    content := 'O pedido do plano ' || v_subject || v_paren || ' foi aprovado.'
               || case when nullif(btrim(p_detail), '') is null then '' else ' O plano está ativo até ' || btrim(p_detail) || '.' end;
  elsif p_kind = 'plan' then
    title := 'Pedido de plano recusado';
    v_tail := case when v_note is null then ' foi recusado.' else ' foi recusado: ' || v_note end;
    content := 'O pedido do plano ' || v_subject || v_paren || v_tail;
  elsif p_kind = 'credits' and p_decision = 'approved' then
    title := 'Créditos adicionados';
    content := 'O pedido de ' || v_subject || ' créditos' || v_paren || ' foi aprovado. Os créditos já estão no seu saldo.';
  elsif p_kind = 'credits' then
    title := 'Pedido de créditos recusado';
    v_tail := case when v_note is null then ' foi recusado.' else ' foi recusado: ' || v_note end;
    content := 'O pedido de ' || v_subject || ' créditos' || v_paren || v_tail;
  elsif p_kind = 'claim' and p_decision = 'approved' then
    title := 'Pagamento confirmado';
    content := 'O seu pagamento de ' || v_subject || v_paren || ' foi confirmado.';
  elsif p_kind = 'claim' then
    title := 'Pagamento não confirmado';
    v_tail := case when v_note is null then ' não foi confirmado.' else ' não foi confirmado: ' || v_note end;
    content := 'O seu pagamento de ' || v_subject || v_paren || v_tail;
  elsif p_kind = 'ad_deposit' and p_decision = 'approved' then
    title := 'Depósito confirmado no HIMMIH Ads';
    content := 'Recebemos ' || v_subject || ' pela transferência ' || coalesce(v_ref, '?')
               || '. O valor já está no saldo da sua conta HIMMIH Ads.';
  elsif p_kind = 'ad_deposit' then
    title := 'Depósito recusado no HIMMIH Ads';
    v_tail := case when v_note is null then ' foi recusado.' else ' foi recusado: ' || v_note end;
    content := 'O depósito de ' || v_subject || ' pela transferência ' || coalesce(v_ref, '?') || v_tail;
  else
    return;
  end if;
  return next;
end;
$$;
revoke all on function public.notice_payment_decision(text, text, text, text, text, text) from public, anon, authenticated;

-- An amount as the notices write it: two decimals and the currency code ("14.99 EUR").
-- (Inline in each trigger: to_char(x, 'FM999999999999990.00') || ' ' || currency.)

-- ---------------------------------------------------------------------------
-- 2. The writer
-- ---------------------------------------------------------------------------
create or replace function public.notify_payment_decision(
  p_user uuid, p_kind text, p_decision text, p_subject text, p_reference text, p_detail text,
  p_note text, p_link text, p_dedupe text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  n record;
begin
  if p_user is null then
    return;
  end if;
  select * into n from public.notice_payment_decision(p_kind, p_decision, p_subject, p_reference, p_detail, p_note);
  if n.type is null then
    return;
  end if;
  begin
    insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
    values (p_user, n.type, left(n.title, 200), left(n.content, 500), 'sent', p_link, left(p_dedupe, 200))
    on conflict (dedupe_key) do nothing;
  exception when others then
    -- The staff note is the only free text: try once without it.
    begin
      select * into n from public.notice_payment_decision(p_kind, p_decision, p_subject, p_reference, p_detail, null);
      insert into public.notifications (user_id, type, title, content, status, link_path, dedupe_key)
      values (p_user, n.type, left(n.title, 200), left(n.content, 500), 'sent', p_link, left(p_dedupe, 200))
      on conflict (dedupe_key) do nothing;
    exception when others then
      -- A notice never undoes a decision.
      raise warning 'payment decision notice % not written: %', p_dedupe, sqlerrm;
    end;
  end;
end;
$$;
revoke all on function public.notify_payment_decision(uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. The triggers, table by table
-- ---------------------------------------------------------------------------
-- The reference column arrived with 20261106170000 (to_jsonb reads it whether or not a runner has it).

create or replace function public.notify_payment_decision_plan()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_plan text;
  v_until text;
begin
  select p.name into v_plan from public.ai_plans p where p.id = new.plan_id;
  if new.status = 'approved' and new.subscription_id is not null then
    select to_char(s.current_period_end at time zone 'UTC', 'DD/MM/YYYY') into v_until
      from public.ai_subscriptions s where s.id = new.subscription_id;
  end if;
  perform public.notify_payment_decision(new.user_id, 'plan', new.status, v_plan, to_jsonb(new) ->> 'reference', v_until,
    case when new.status = 'rejected' then new.handled_note end, '/credits',
    'payment_decision:ai_subscription_requests:' || new.id::text || ':' || new.status);
  return null;
end;
$$;
revoke all on function public.notify_payment_decision_plan() from public, anon, authenticated;

create or replace function public.notify_payment_decision_credits()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.notify_payment_decision(new.user_id, 'credits', new.status, new.credits_amount::text, to_jsonb(new) ->> 'reference', null,
    case when new.status = 'rejected' then new.handled_note end, '/credits',
    'payment_decision:ai_credit_purchase_requests:' || new.id::text || ':' || new.status);
  return null;
end;
$$;
revoke all on function public.notify_payment_decision_credits() from public, anon, authenticated;

create or replace function public.notify_payment_decision_claim()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_decision text := case new.status when 'verified' then 'approved' else 'rejected' end;
begin
  perform public.notify_payment_decision(new.user_id, 'claim', v_decision,
    to_char(new.amount_claimed, 'FM999999999999990.00') || ' ' || new.currency, to_jsonb(new) ->> 'reference', null,
    case when v_decision = 'rejected' then new.review_note end, '/messages?type=admin',
    'payment_decision:payment_claims:' || new.id::text || ':' || new.status);
  return null;
end;
$$;
revoke all on function public.notify_payment_decision_claim() from public, anon, authenticated;

create or replace function public.notify_payment_decision_ad_deposit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_decision text := case new.status when 'CONFIRMED' then 'approved' else 'rejected' end;
  -- Confirmed: what ARRIVED (the ledger was credited with that). Rejected: what was asked for.
  v_cents bigint := case when v_decision = 'approved' then coalesce(new.received_cents, new.amount_cents) else new.amount_cents end;
  v_currency text := case when v_decision = 'approved' then coalesce(new.received_currency, new.currency) else new.currency end;
begin
  perform public.notify_payment_decision(new.requested_by, 'ad_deposit', v_decision,
    to_char(v_cents / 100.0, 'FM999999999999990.00') || ' ' || v_currency, new.reference, null,
    case when v_decision = 'rejected' then new.handled_note end, '/ads-sso',
    'payment_decision:ad_manual_deposits:' || new.id::text || ':' || new.status);
  return null;
end;
$$;
revoke all on function public.notify_payment_decision_ad_deposit() from public, anon, authenticated;

do $triggers$
begin
  if to_regclass('public.ai_subscription_requests') is not null then
    drop trigger if exists payment_decision_notice on public.ai_subscription_requests;
    create trigger payment_decision_notice
      after update of status on public.ai_subscription_requests
      for each row
      when (old.status is distinct from new.status and new.status in ('approved', 'rejected'))
      execute function public.notify_payment_decision_plan();
  end if;
  if to_regclass('public.ai_credit_purchase_requests') is not null then
    drop trigger if exists payment_decision_notice on public.ai_credit_purchase_requests;
    create trigger payment_decision_notice
      after update of status on public.ai_credit_purchase_requests
      for each row
      when (old.status is distinct from new.status and new.status in ('approved', 'rejected'))
      execute function public.notify_payment_decision_credits();
  end if;
  if to_regclass('public.payment_claims') is not null then
    drop trigger if exists payment_decision_notice on public.payment_claims;
    create trigger payment_decision_notice
      after update of status on public.payment_claims
      for each row
      when (old.status is distinct from new.status and new.status in ('verified', 'rejected'))
      execute function public.notify_payment_decision_claim();
  end if;
  if to_regclass('public.ad_manual_deposits') is not null then
    drop trigger if exists payment_decision_notice on public.ad_manual_deposits;
    create trigger payment_decision_notice
      after update of status on public.ad_manual_deposits
      for each row
      when (old.status is distinct from new.status and new.status in ('CONFIRMED', 'REJECTED'))
      execute function public.notify_payment_decision_ad_deposit();
  end if;
end
$triggers$;

-- ---------------------------------------------------------------------------
-- 4. The other four languages
-- ---------------------------------------------------------------------------
-- One row per Portuguese pattern with its en/fr/es/sw templates, unfolded into the catalogue. Within
-- a type and field the specific form (with a reference, with a note) comes before the general one.
do $catalogue$
begin
  if to_regclass('public.notification_translations') is null then
    return;
  end if;
  delete from public.notification_translations
   where type in ('payment_plan_approved', 'payment_plan_rejected', 'payment_credits_approved', 'payment_credits_rejected',
                  'payment_claim_approved', 'payment_claim_rejected', 'payment_ad_deposit_approved', 'payment_ad_deposit_rejected');
  insert into public.notification_translations (type, field, lang, position, pattern, template)
  select s.type, s.field, l.lang, s.position, s.pattern,
         case l.lang when 'en' then s.en when 'fr' then s.fr when 'es' then s.es else s.sw end
    from (values
      -- Plans
      ('payment_plan_approved', 'title', 1, '^Plano (.+) ativo$',
        '\1 plan active', 'Forfait \1 actif', 'Plan \1 activo', 'Mpango wa \1 unatumika'),
      ('payment_plan_approved', 'content', 1, '^O pedido do plano (.+?) \(referência (.+?)\) foi aprovado\. O plano está ativo até (.+)\.$',
        'Your request for the \1 plan (reference \2) was approved. The plan is active until \3.',
        'Votre demande du forfait \1 (référence \2) a été approuvée. Le forfait est actif jusqu''au \3.',
        'Su solicitud del plan \1 (referencia \2) fue aprobada. El plan está activo hasta el \3.',
        'Ombi lako la mpango wa \1 (kumbukumbu \2) limeidhinishwa. Mpango unatumika hadi \3.'),
      ('payment_plan_approved', 'content', 2, '^O pedido do plano (.+) foi aprovado\. O plano está ativo até (.+)\.$',
        'Your request for the \1 plan was approved. The plan is active until \2.',
        'Votre demande du forfait \1 a été approuvée. Le forfait est actif jusqu''au \2.',
        'Su solicitud del plan \1 fue aprobada. El plan está activo hasta el \2.',
        'Ombi lako la mpango wa \1 limeidhinishwa. Mpango unatumika hadi \2.'),
      ('payment_plan_approved', 'content', 3, '^O pedido do plano (.+?) \(referência (.+?)\) foi aprovado\.$',
        'Your request for the \1 plan (reference \2) was approved.',
        'Votre demande du forfait \1 (référence \2) a été approuvée.',
        'Su solicitud del plan \1 (referencia \2) fue aprobada.',
        'Ombi lako la mpango wa \1 (kumbukumbu \2) limeidhinishwa.'),
      ('payment_plan_approved', 'content', 4, '^O pedido do plano (.+) foi aprovado\.$',
        'Your request for the \1 plan was approved.',
        'Votre demande du forfait \1 a été approuvée.',
        'Su solicitud del plan \1 fue aprobada.',
        'Ombi lako la mpango wa \1 limeidhinishwa.'),
      ('payment_plan_rejected', 'title', 1, '^Pedido de plano recusado$',
        'Plan request declined', 'Demande de forfait refusée', 'Solicitud de plan rechazada', 'Ombi la mpango limekataliwa'),
      ('payment_plan_rejected', 'content', 1, '^O pedido do plano (.+?) \(referência (.+?)\) foi recusado: (.+)$',
        'Your request for the \1 plan (reference \2) was declined: \3',
        'Votre demande du forfait \1 (référence \2) a été refusée : \3',
        'Su solicitud del plan \1 (referencia \2) fue rechazada: \3',
        'Ombi lako la mpango wa \1 (kumbukumbu \2) limekataliwa: \3'),
      ('payment_plan_rejected', 'content', 2, '^O pedido do plano (.+?) \(referência (.+?)\) foi recusado\.$',
        'Your request for the \1 plan (reference \2) was declined.',
        'Votre demande du forfait \1 (référence \2) a été refusée.',
        'Su solicitud del plan \1 (referencia \2) fue rechazada.',
        'Ombi lako la mpango wa \1 (kumbukumbu \2) limekataliwa.'),
      ('payment_plan_rejected', 'content', 3, '^O pedido do plano (.+?) foi recusado: (.+)$',
        'Your request for the \1 plan was declined: \2',
        'Votre demande du forfait \1 a été refusée : \2',
        'Su solicitud del plan \1 fue rechazada: \2',
        'Ombi lako la mpango wa \1 limekataliwa: \2'),
      ('payment_plan_rejected', 'content', 4, '^O pedido do plano (.+) foi recusado\.$',
        'Your request for the \1 plan was declined.',
        'Votre demande du forfait \1 a été refusée.',
        'Su solicitud del plan \1 fue rechazada.',
        'Ombi lako la mpango wa \1 limekataliwa.'),
      -- Credit packs
      ('payment_credits_approved', 'title', 1, '^Créditos adicionados$',
        'Credits added', 'Crédits ajoutés', 'Créditos añadidos', 'Krediti zimeongezwa'),
      ('payment_credits_approved', 'content', 1, '^O pedido de (.+?) créditos \(referência (.+?)\) foi aprovado\. Os créditos já estão no seu saldo\.$',
        'Your request for \1 credits (reference \2) was approved. The credits are already in your balance.',
        'Votre demande de \1 crédits (référence \2) a été approuvée. Les crédits sont déjà sur votre solde.',
        'Su solicitud de \1 créditos (referencia \2) fue aprobada. Los créditos ya están en su saldo.',
        'Ombi lako la krediti \1 (kumbukumbu \2) limeidhinishwa. Krediti tayari ziko kwenye salio lako.'),
      ('payment_credits_approved', 'content', 2, '^O pedido de (.+?) créditos foi aprovado\. Os créditos já estão no seu saldo\.$',
        'Your request for \1 credits was approved. The credits are already in your balance.',
        'Votre demande de \1 crédits a été approuvée. Les crédits sont déjà sur votre solde.',
        'Su solicitud de \1 créditos fue aprobada. Los créditos ya están en su saldo.',
        'Ombi lako la krediti \1 limeidhinishwa. Krediti tayari ziko kwenye salio lako.'),
      ('payment_credits_rejected', 'title', 1, '^Pedido de créditos recusado$',
        'Credit request declined', 'Demande de crédits refusée', 'Solicitud de créditos rechazada', 'Ombi la krediti limekataliwa'),
      ('payment_credits_rejected', 'content', 1, '^O pedido de (.+?) créditos \(referência (.+?)\) foi recusado: (.+)$',
        'Your request for \1 credits (reference \2) was declined: \3',
        'Votre demande de \1 crédits (référence \2) a été refusée : \3',
        'Su solicitud de \1 créditos (referencia \2) fue rechazada: \3',
        'Ombi lako la krediti \1 (kumbukumbu \2) limekataliwa: \3'),
      ('payment_credits_rejected', 'content', 2, '^O pedido de (.+?) créditos \(referência (.+?)\) foi recusado\.$',
        'Your request for \1 credits (reference \2) was declined.',
        'Votre demande de \1 crédits (référence \2) a été refusée.',
        'Su solicitud de \1 créditos (referencia \2) fue rechazada.',
        'Ombi lako la krediti \1 (kumbukumbu \2) limekataliwa.'),
      ('payment_credits_rejected', 'content', 3, '^O pedido de (.+?) créditos foi recusado: (.+)$',
        'Your request for \1 credits was declined: \2',
        'Votre demande de \1 crédits a été refusée : \2',
        'Su solicitud de \1 créditos fue rechazada: \2',
        'Ombi lako la krediti \1 limekataliwa: \2'),
      ('payment_credits_rejected', 'content', 4, '^O pedido de (.+?) créditos foi recusado\.$',
        'Your request for \1 credits was declined.',
        'Votre demande de \1 crédits a été refusée.',
        'Su solicitud de \1 créditos fue rechazada.',
        'Ombi lako la krediti \1 limekataliwa.'),
      -- "Já paguei" claims
      ('payment_claim_approved', 'title', 1, '^Pagamento confirmado$',
        'Payment confirmed', 'Paiement confirmé', 'Pago confirmado', 'Malipo yamethibitishwa'),
      ('payment_claim_approved', 'content', 1, '^O seu pagamento de (.+?) \(referência (.+?)\) foi confirmado\.$',
        'Your payment of \1 (reference \2) was confirmed.',
        'Votre paiement de \1 (référence \2) a été confirmé.',
        'Su pago de \1 (referencia \2) fue confirmado.',
        'Malipo yako ya \1 (kumbukumbu \2) yamethibitishwa.'),
      ('payment_claim_approved', 'content', 2, '^O seu pagamento de (.+) foi confirmado\.$',
        'Your payment of \1 was confirmed.',
        'Votre paiement de \1 a été confirmé.',
        'Su pago de \1 fue confirmado.',
        'Malipo yako ya \1 yamethibitishwa.'),
      ('payment_claim_rejected', 'title', 1, '^Pagamento não confirmado$',
        'Payment not confirmed', 'Paiement non confirmé', 'Pago no confirmado', 'Malipo hayajathibitishwa'),
      ('payment_claim_rejected', 'content', 1, '^O seu pagamento de (.+?) \(referência (.+?)\) não foi confirmado: (.+)$',
        'Your payment of \1 (reference \2) was not confirmed: \3',
        'Votre paiement de \1 (référence \2) n''a pas été confirmé : \3',
        'Su pago de \1 (referencia \2) no fue confirmado: \3',
        'Malipo yako ya \1 (kumbukumbu \2) hayajathibitishwa: \3'),
      ('payment_claim_rejected', 'content', 2, '^O seu pagamento de (.+?) \(referência (.+?)\) não foi confirmado\.$',
        'Your payment of \1 (reference \2) was not confirmed.',
        'Votre paiement de \1 (référence \2) n''a pas été confirmé.',
        'Su pago de \1 (referencia \2) no fue confirmado.',
        'Malipo yako ya \1 (kumbukumbu \2) hayajathibitishwa.'),
      ('payment_claim_rejected', 'content', 3, '^O seu pagamento de (.+?) não foi confirmado: (.+)$',
        'Your payment of \1 was not confirmed: \2',
        'Votre paiement de \1 n''a pas été confirmé : \2',
        'Su pago de \1 no fue confirmado: \2',
        'Malipo yako ya \1 hayajathibitishwa: \2'),
      ('payment_claim_rejected', 'content', 4, '^O seu pagamento de (.+) não foi confirmado\.$',
        'Your payment of \1 was not confirmed.',
        'Votre paiement de \1 n''a pas été confirmé.',
        'Su pago de \1 no fue confirmado.',
        'Malipo yako ya \1 hayajathibitishwa.'),
      -- HIMMIH Ads bank-transfer deposits
      ('payment_ad_deposit_approved', 'title', 1, '^Depósito confirmado no HIMMIH Ads$',
        'Deposit confirmed on HIMMIH Ads', 'Dépôt confirmé sur HIMMIH Ads', 'Depósito confirmado en HIMMIH Ads', 'Amana imethibitishwa kwenye HIMMIH Ads'),
      ('payment_ad_deposit_approved', 'content', 1, '^Recebemos (.+?) pela transferência (.+?)\. O valor já está no saldo da sua conta HIMMIH Ads\.$',
        'We received \1 for transfer \2. The amount is already in your HIMMIH Ads account balance.',
        'Nous avons reçu \1 pour le virement \2. Le montant est déjà sur le solde de votre compte HIMMIH Ads.',
        'Recibimos \1 por la transferencia \2. El importe ya está en el saldo de su cuenta de HIMMIH Ads.',
        'Tumepokea \1 kwa uhamisho \2. Kiasi tayari kiko kwenye salio la akaunti yako ya HIMMIH Ads.'),
      ('payment_ad_deposit_rejected', 'title', 1, '^Depósito recusado no HIMMIH Ads$',
        'Deposit declined on HIMMIH Ads', 'Dépôt refusé sur HIMMIH Ads', 'Depósito rechazado en HIMMIH Ads', 'Amana imekataliwa kwenye HIMMIH Ads'),
      ('payment_ad_deposit_rejected', 'content', 1, '^O depósito de (.+?) pela transferência (.+?) foi recusado: (.+)$',
        'The deposit of \1 by transfer \2 was declined: \3',
        'Le dépôt de \1 par le virement \2 a été refusé : \3',
        'El depósito de \1 por la transferencia \2 fue rechazado: \3',
        'Amana ya \1 kwa uhamisho \2 imekataliwa: \3'),
      ('payment_ad_deposit_rejected', 'content', 2, '^O depósito de (.+?) pela transferência (.+) foi recusado\.$',
        'The deposit of \1 by transfer \2 was declined.',
        'Le dépôt de \1 par le virement \2 a été refusé.',
        'El depósito de \1 por la transferencia \2 fue rechazado.',
        'Amana ya \1 kwa uhamisho \2 imekataliwa.')
    ) as s(type, field, position, pattern, en, fr, es, sw)
    cross join (values ('en'), ('fr'), ('es'), ('sw')) as l(lang);
end
$catalogue$;
