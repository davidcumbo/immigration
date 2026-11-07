-- The staff console's "HIMMIH Business" section (the owner, 2026-11-07): "Os pedidos de BUSINESS e de ads devem estar
-- numa seção nova chamada HIMMIH business"; "o admin pode dar acesso de qualquer seção a qualquer funcionário e este
-- funcionário terá poder de manusear a secção que tem acesso (somente seção que tem acesso)"; "Eu quero que todos pedidos
-- de negócio (HIMMIH BUSINESS e HIMMIH ads) passam dentro da secção que estás a construir."
--
-- WHO. The administrator reaches the section as before (is_admin() inside the products' staff checks). A worker reaches it
-- with the worker permission 'himmih_business', which the administrator grants in Funcionários (worker_create /
-- worker_set_permissions store any permission name; the console lists it in src/lib/workerPermissions.ts).
--
-- THE RULE. Exactly the functions the section calls also accept public.himmih_business_section_allowed(), which is
-- worker_has_permission('himmih_business'): an active worker, an account in good standing and the staff second factor
-- (20261107193000, 20261107194000). business_is_staff(), business_is_admin(), ads_is_staff() and ads_is_admin() are NOT
-- widened: they open settings, money adjustments, plan and pack editing, tiers, account levels, domain blocks, Talents and
-- the audience, which this permission never reaches. The functions, each edited in place (below):
--   reads      business_admin_plans, business_admin_panfilo, business_admin_queue, business_admin_verification_detail,
--              business_admin_partner_queue, business_admin_transfer_evidence, ads_admin_queue,
--              ads_admin_list_manual_deposits, ads_admin_transfer_evidence;
--   evidence   transfer_evidence_staff_may (see a selfie, through transfer_evidence_photo_key) and
--              transfer_evidence_staff_may_manage (delete it) — for the sources of the HB-, HC- and HA- references only
--              (business_plan_requests, business_credit_requests, ad_manual_deposits);
--   decisions  business_admin_review_plan_request, business_admin_review_credit_request,
--              business_admin_review_verification, business_admin_review_partner, business_admin_review_offer,
--              ads_admin_confirm_manual_deposit, ads_admin_reject_manual_deposit, ads_admin_review_campaign,
--              ads_admin_review_verification, ads_admin_resolve_report.
-- THE CONSERVATIVE EXCEPTION. A campaign that requires a senior reviewer, and an ENTERPRISE-level advertiser verification,
-- stay with an Ads administrator: the section worker sees them, but approving them still asks ads_is_admin(), unchanged,
-- and is refused (42501). Every other request of the section the worker can decide.
-- Every other rule of each function stays, for everyone: notes and their lengths, one decision per request (row locks,
-- status checks), the received amount and currency, the verified bank claim above the configured amount, one claim paying
-- for one thing, high-risk advertising needing a verified advertiser.
--
-- CONFLICTS OF INTEREST. A section worker never decides on an organization or ad account they belong to, nor on a request
-- they made, submitted, created or reported (public.himmih_business_section_refuse_own(), 42501). "Belong to" covers a
-- member or creator of the organization or ad account, the owner of its business page, and a member or creator of the
-- organization that holds an ad account. The two Ads deposit functions already refuse members and requesters to everyone
-- (20261107195000) and keep doing so; a section worker also passes the wider check there.
--
-- RECORDS. Every decision is still recorded where the function records it today (organization_audit_logs through
-- business_audit, the Ads audit through ads_audit, the evidence audit). A section worker's decision is also written to
-- worker_action_log (worker_log_action, permission 'himmih_business'), so it counts in the worker's activity.
--
-- HOW. Each function is edited IN PLACE from its live definition (pg_get_functiondef): every text this file changes must
-- appear exactly once, or the file refuses to run (the pattern of 20261107140000_looks_business_ads.sql), and a function
-- already edited is left alone, so the file can be applied twice. CREATE OR REPLACE keeps each function's grants; the
-- self-check at the end restates them. The definitions replaced are kept in business_rollback_20261107210000.
--
-- ROLLBACK (as postgres, in one transaction):
--   do $$ declare d jsonb; begin for d in select definition from public.business_rollback_20261107210000 loop execute d #>> '{}'; end loop; end $$;
--   drop table if exists public.business_rollback_20261107210000;
--   drop function if exists public.himmih_business_section_refuse_own(uuid, uuid, uuid);
--   drop function if exists public.himmih_business_section_allowed();
-- Taking 'himmih_business' away from every worker (worker_set_permissions) closes the section without a migration.

set local lock_timeout = '5s';

do $pre$
begin
  if to_regprocedure('public.worker_has_permission(text)') is null
     or pg_get_functiondef('public.worker_has_permission(text)'::regprocedure) !~ 'account_in_good_standing'
     or pg_get_functiondef('public.worker_has_permission(text)'::regprocedure) !~ 'staff_second_factor_ok' then
    raise exception 'console business requests: apply 20261107193000_staff_powers.sql and 20261107194000_staff_second_factor.sql first';
  end if;
  if to_regprocedure('public.worker_log_action(text,text,text,uuid)') is null then
    raise exception 'console business requests: worker_log_action() is missing (20260813140000_workers_rbac.sql)';
  end if;
  if to_regprocedure('public.transfer_evidence_staff_may_manage(text)') is null then
    raise exception 'console business requests: apply 20261106170400_transfer_evidence.sql first';
  end if;
  if pg_get_functiondef('public.ads_admin_reject_manual_deposit(uuid,text)'::regprocedure) !~ 'ad_account_members'
     or pg_get_functiondef('public.ads_admin_confirm_manual_deposit(uuid,text,bigint,text,text,uuid,text)'::regprocedure) !~ 'ad_account_members' then
    raise exception 'console business requests: apply 20261107195000_himmih_ads_money_inventory_hardening.sql first';
  end if;
end
$pre$;

create table if not exists public.business_rollback_20261107210000 (
  signature text primary key,
  definition jsonb not null,
  saved_at timestamptz not null default now()
);
alter table public.business_rollback_20261107210000 enable row level security;
revoke all on public.business_rollback_20261107210000 from public, anon, authenticated, service_role;

-- The section's two helpers ---------------------------------------------------------------------------------------------

-- May the caller act in the console's HIMMIH Business section as a worker? Not callable by clients: only the functions
-- below ask it.
create or replace function public.himmih_business_section_allowed()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.worker_has_permission('himmih_business');
$$;
revoke all on function public.himmih_business_section_allowed() from public, anon, authenticated;

-- A section worker never decides on an organization or ad account they belong to, nor on their own request. "Belong to"
-- is read widely: a member or the creator of the organization or ad account, the owner of its business page, and, for an
-- ad account an organization holds, a member or the creator of that organization.
create or replace function public.himmih_business_section_refuse_own(p_org_id uuid, p_ad_account_id uuid, p_requested_by uuid)
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null
     or (p_requested_by is not null and p_requested_by = v_uid)
     or (p_org_id is not null and (
           exists (select 1 from public.organization_members m where m.organization_id = p_org_id and m.user_id = v_uid)
           or exists (select 1 from public.organizations o where o.id = p_org_id
                        and (o.created_by = v_uid
                             or exists (select 1 from public.business_profiles bp where bp.id = o.business_page_id and bp.owner_id = v_uid)))))
     or (p_ad_account_id is not null and (
           exists (select 1 from public.ad_account_members m where m.ad_account_id = p_ad_account_id and m.user_id = v_uid)
           or exists (select 1 from public.ad_accounts a where a.id = p_ad_account_id
                        and (a.created_by = v_uid
                             or exists (select 1 from public.business_profiles bp where bp.id = a.business_page_id and bp.owner_id = v_uid)
                             or exists (select 1 from public.organization_members m where m.organization_id = a.organization_id and m.user_id = v_uid)
                             or exists (select 1 from public.organizations o where o.id = a.organization_id and o.created_by = v_uid))))) then
    raise exception 'himmih business: a request of an organization or ad account you belong to is decided by another staff member'
      using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.himmih_business_section_refuse_own(uuid, uuid, uuid) from public, anon, authenticated;

-- The edits, in order: (function, text that must appear exactly once, its replacement) ------------------------------------

create temp table if not exists console_business_edits (ord integer generated always as identity, signature text, old_text text, new_text text);
truncate console_business_edits;
insert into console_business_edits (signature, old_text, new_text) values
  ($s$public.business_admin_plans()$s$, $o$perform public.business_require_staff(false);$o$, $n$if not public.himmih_business_section_allowed() then perform public.business_require_staff(false); end if;$n$),
  ($s$public.business_admin_panfilo()$s$, $o$perform public.business_require_staff(false);$o$, $n$if not public.himmih_business_section_allowed() then perform public.business_require_staff(false); end if;$n$),
  ($s$public.business_admin_queue()$s$, $o$perform public.business_require_staff(false);$o$, $n$if not public.himmih_business_section_allowed() then perform public.business_require_staff(false); end if;$n$),
  ($s$public.business_admin_verification_detail(uuid)$s$, $o$perform public.business_require_staff(false);$o$, $n$if not public.himmih_business_section_allowed() then perform public.business_require_staff(false); end if;$n$),
  ($s$public.business_admin_partner_queue()$s$, $o$perform public.business_require_staff();$o$, $n$if not public.himmih_business_section_allowed() then perform public.business_require_staff(); end if;$n$),
  ($s$public.business_admin_transfer_evidence(text[])$s$, $o$perform public.business_require_staff(false);$o$, $n$if not public.himmih_business_section_allowed() then perform public.business_require_staff(false); end if;$n$),
  ($s$public.ads_admin_queue()$s$, $o$perform public.ads_admin_require(false);$o$, $n$if not public.himmih_business_section_allowed() then perform public.ads_admin_require(false); end if;$n$),
  ($s$public.ads_admin_list_manual_deposits(text,integer)$s$, $o$perform public.ads_admin_require(false);$o$, $n$if not public.himmih_business_section_allowed() then perform public.ads_admin_require(false); end if;$n$),
  ($s$public.ads_admin_transfer_evidence(text[])$s$, $o$perform public.ads_admin_require(false);$o$, $n$if not public.himmih_business_section_allowed() then perform public.ads_admin_require(false); end if;$n$),
  ($s$public.transfer_evidence_staff_may(text)$s$, $o$return coalesce(v_ok, false);$o$, $n$if not coalesce(v_ok, false) and p_source in ('ad_manual_deposits', 'business_plan_requests', 'business_credit_requests') then
    v_ok := public.himmih_business_section_allowed();
  end if;
  return coalesce(v_ok, false);$n$),
  ($s$public.transfer_evidence_staff_may_manage(text)$s$, $o$return coalesce(v_ok, false);$o$, $n$if not coalesce(v_ok, false) and p_source in ('ad_manual_deposits', 'business_plan_requests', 'business_credit_requests') then
    v_ok := public.himmih_business_section_allowed();
  end if;
  return coalesce(v_ok, false);$n$),
  ($s$public.business_admin_review_plan_request(uuid,boolean,text)$s$, $o$declare
$o$, $n$declare
  v_section boolean := public.himmih_business_section_allowed();
$n$),
  ($s$public.business_admin_review_plan_request(uuid,boolean,text)$s$, $o$perform public.business_require_staff(true);$o$, $n$if not v_section then perform public.business_require_staff(true); end if;$n$),
  ($s$public.business_admin_review_plan_request(uuid,boolean,text)$s$, $o$if not coalesce(p_approve, false) and v_note is null then$o$, $n$if v_section then perform public.himmih_business_section_refuse_own(v_request.organization_id, null, v_request.requested_by); end if;
  if not coalesce(p_approve, false) and v_note is null then$n$),
  ($s$public.business_admin_review_plan_request(uuid,boolean,text)$s$, $o$return jsonb_build_object('ok', true);$o$, $n$if v_section then perform public.worker_log_action('himmih_business', case when p_approve then 'plan_request_approved' else 'plan_request_rejected' end, 'business_plan_request', v_request.id); end if;
  return jsonb_build_object('ok', true);$n$),
  ($s$public.business_admin_review_credit_request(uuid,boolean,text)$s$, $o$declare
$o$, $n$declare
  v_section boolean := public.himmih_business_section_allowed();
$n$),
  ($s$public.business_admin_review_credit_request(uuid,boolean,text)$s$, $o$perform public.business_require_staff(true);$o$, $n$if not v_section then perform public.business_require_staff(true); end if;$n$),
  ($s$public.business_admin_review_credit_request(uuid,boolean,text)$s$, $o$if not coalesce(p_approve, false) and v_note is null then$o$, $n$if v_section then perform public.himmih_business_section_refuse_own(v_request.organization_id, null, v_request.requested_by); end if;
  if not coalesce(p_approve, false) and v_note is null then$n$),
  ($s$public.business_admin_review_credit_request(uuid,boolean,text)$s$, $o$return jsonb_build_object('ok', true);$o$, $n$if v_section then perform public.worker_log_action('himmih_business', case when p_approve then 'credit_request_approved' else 'credit_request_rejected' end, 'business_credit_request', v_request.id); end if;
  return jsonb_build_object('ok', true);$n$),
  ($s$public.business_admin_review_verification(uuid,boolean,text)$s$, $o$declare
$o$, $n$declare
  v_section boolean := public.himmih_business_section_allowed();
$n$),
  ($s$public.business_admin_review_verification(uuid,boolean,text)$s$, $o$perform public.business_require_staff(false);$o$, $n$if not v_section then perform public.business_require_staff(false); end if;$n$),
  ($s$public.business_admin_review_verification(uuid,boolean,text)$s$, $o$update public.organization_verifications$o$, $n$if v_section then perform public.himmih_business_section_refuse_own(v_ver.organization_id, null, v_ver.submitted_by); end if;
  update public.organization_verifications$n$),
  ($s$public.business_admin_review_verification(uuid,boolean,text)$s$, $o$return jsonb_build_object('ok', true);$o$, $n$if v_section then perform public.worker_log_action('himmih_business', case when p_approve then 'organization_verification_approved' else 'organization_verification_rejected' end, 'organization_verification', v_ver.id); end if;
  return jsonb_build_object('ok', true);$n$),
  ($s$public.business_admin_review_partner(uuid,text,text)$s$, $o$declare
$o$, $n$declare
  v_section boolean := public.himmih_business_section_allowed();
$n$),
  ($s$public.business_admin_review_partner(uuid,text,text)$s$, $o$perform public.business_require_staff();$o$, $n$if not v_section then perform public.business_require_staff(); end if;$n$),
  ($s$public.business_admin_review_partner(uuid,text,text)$s$, $o$update public.partner_profiles set status = p_decision$o$, $n$if v_section then perform public.himmih_business_section_refuse_own(p_org_id, null, v_profile.submitted_by); end if;
  update public.partner_profiles set status = p_decision$n$),
  ($s$public.business_admin_review_partner(uuid,text,text)$s$, $o$return jsonb_build_object('ok', true);$o$, $n$if v_section then perform public.worker_log_action('himmih_business', 'partner_' || lower(p_decision), 'organization', p_org_id); end if;
  return jsonb_build_object('ok', true);$n$),
  ($s$public.business_admin_review_offer(uuid,text,text)$s$, $o$declare
$o$, $n$declare
  v_section boolean := public.himmih_business_section_allowed();
$n$),
  ($s$public.business_admin_review_offer(uuid,text,text)$s$, $o$perform public.business_require_staff();$o$, $n$if not v_section then perform public.business_require_staff(); end if;$n$),
  ($s$public.business_admin_review_offer(uuid,text,text)$s$, $o$update public.partner_offers set status = p_decision$o$, $n$if v_section then perform public.himmih_business_section_refuse_own(v_offer.organization_id, null, v_offer.created_by); end if;
  update public.partner_offers set status = p_decision$n$),
  ($s$public.business_admin_review_offer(uuid,text,text)$s$, $o$return jsonb_build_object('ok', true);$o$, $n$if v_section then perform public.worker_log_action('himmih_business', 'offer_' || lower(p_decision), 'partner_offer', p_offer_id); end if;
  return jsonb_build_object('ok', true);$n$),
  ($s$public.ads_admin_confirm_manual_deposit(uuid,text,bigint,text,text,uuid,text)$s$, $o$declare
$o$, $n$declare
  v_section boolean := public.himmih_business_section_allowed();
$n$),
  ($s$public.ads_admin_confirm_manual_deposit(uuid,text,bigint,text,text,uuid,text)$s$, $o$perform public.ads_admin_require(true);$o$, $n$if not v_section then perform public.ads_admin_require(true); end if;$n$),
  ($s$public.ads_admin_confirm_manual_deposit(uuid,text,bigint,text,text,uuid,text)$s$, $o$-- Separation of duties: a request of an account the administrator belongs to (or made) is handled by another one.$o$, $n$if v_section then perform public.himmih_business_section_refuse_own(null, v_row.ad_account_id, v_row.requested_by); end if;
  -- Separation of duties: a request of an account the administrator belongs to (or made) is handled by another one.$n$),
  ($s$public.ads_admin_confirm_manual_deposit(uuid,text,bigint,text,text,uuid,text)$s$, $o$return jsonb_build_object('ok', true, 'replayed', false);$o$, $n$if v_section then perform public.worker_log_action('himmih_business', 'manual_deposit_confirmed', 'ad_manual_deposit', v_row.id); end if;
  return jsonb_build_object('ok', true, 'replayed', false);$n$),
  ($s$public.ads_admin_reject_manual_deposit(uuid,text)$s$, $o$declare
$o$, $n$declare
  v_section boolean := public.himmih_business_section_allowed();
$n$),
  ($s$public.ads_admin_reject_manual_deposit(uuid,text)$s$, $o$perform public.ads_admin_require(true);$o$, $n$if not v_section then perform public.ads_admin_require(true); end if;$n$),
  ($s$public.ads_admin_reject_manual_deposit(uuid,text)$s$, $o$-- Separation of duties: a request of an account the administrator belongs to (or made) is handled by another one.$o$, $n$if v_section then perform public.himmih_business_section_refuse_own(null, v_row.ad_account_id, v_row.requested_by); end if;
  -- Separation of duties: a request of an account the administrator belongs to (or made) is handled by another one.$n$),
  ($s$public.ads_admin_reject_manual_deposit(uuid,text)$s$, $o$return jsonb_build_object('ok', true);$o$, $n$if v_section then perform public.worker_log_action('himmih_business', 'manual_deposit_rejected', 'ad_manual_deposit', v_row.id); end if;
  return jsonb_build_object('ok', true);$n$),
  ($s$public.ads_admin_review_campaign(uuid,text,text)$s$, $o$declare
$o$, $n$declare
  v_section boolean := public.himmih_business_section_allowed();
$n$),
  ($s$public.ads_admin_review_campaign(uuid,text,text)$s$, $o$perform public.ads_admin_require(false);$o$, $n$if not v_section then perform public.ads_admin_require(false); end if;$n$),
  ($s$public.ads_admin_review_campaign(uuid,text,text)$s$, $o$if p_decision in ('APPROVED', 'LIMITED') then$o$, $n$if v_section then perform public.himmih_business_section_refuse_own(null, v_c.ad_account_id, v_c.created_by); end if;
  if p_decision in ('APPROVED', 'LIMITED') then$n$),
  ($s$public.ads_admin_review_campaign(uuid,text,text)$s$, $o$return jsonb_build_object('status', v_next);$o$, $n$if v_section then perform public.worker_log_action('himmih_business', 'campaign_' || lower(p_decision), 'ad_campaign', v_c.id); end if;
  return jsonb_build_object('status', v_next);$n$),
  ($s$public.ads_admin_review_verification(uuid,boolean,text)$s$, $o$declare
$o$, $n$declare
  v_section boolean := public.himmih_business_section_allowed();
$n$),
  ($s$public.ads_admin_review_verification(uuid,boolean,text)$s$, $o$perform public.ads_admin_require(false);$o$, $n$if not v_section then perform public.ads_admin_require(false); end if;$n$),
  ($s$public.ads_admin_review_verification(uuid,boolean,text)$s$, $o$if p_approve and v_v.requested_level = 'ENTERPRISE_VERIFIED'$o$, $n$if v_section then perform public.himmih_business_section_refuse_own(null, v_v.ad_account_id, v_v.submitted_by); end if;
  if p_approve and v_v.requested_level = 'ENTERPRISE_VERIFIED'$n$),
  ($s$public.ads_admin_review_verification(uuid,boolean,text)$s$, $o$return jsonb_build_object('ok', true);$o$, $n$if v_section then perform public.worker_log_action('himmih_business', case when p_approve then 'advertiser_verification_approved' else 'advertiser_verification_rejected' end, 'ad_advertiser_verification', v_v.id); end if;
  return jsonb_build_object('ok', true);$n$),
  ($s$public.ads_admin_resolve_report(uuid,text,text)$s$, $o$declare
$o$, $n$declare
  v_section boolean := public.himmih_business_section_allowed();
$n$),
  ($s$public.ads_admin_resolve_report(uuid,text,text)$s$, $o$perform public.ads_admin_require(false);$o$, $n$if not v_section then perform public.ads_admin_require(false); end if;$n$),
  ($s$public.ads_admin_resolve_report(uuid,text,text)$s$, $o$select s.campaign_id into v_campaign$o$, $n$if v_section then perform public.himmih_business_section_refuse_own(null, v_unit.ad_account_id,
    (select r.reporter_id from public.ad_unit_reports r where r.ad_unit_id = p_unit_id and r.status = 'OPEN' and r.reporter_id = auth.uid() limit 1)); end if;
  select s.campaign_id into v_campaign$n$),
  ($s$public.ads_admin_resolve_report(uuid,text,text)$s$, $o$return jsonb_build_object('ok', true, 'reports', v_count);$o$, $n$if v_section then perform public.worker_log_action('himmih_business', case when p_action = 'REMOVE_AD' then 'ad_report_removed' else 'ad_report_dismissed' end, 'ad_unit', p_unit_id); end if;
  return jsonb_build_object('ok', true, 'reports', v_count);$n$)
;

do $section$
declare
  v_sig text;
  v_def text;
  v_new text;
  v_edit record;
  v_count integer;
begin
  for v_sig in select e.signature from console_business_edits e group by e.signature order by min(e.ord) loop
    if to_regprocedure(v_sig) is null then
      raise exception '% does not exist: apply the HIMMIH Business and HIMMIH Ads migrations first', v_sig;
    end if;
    v_def := pg_catalog.pg_get_functiondef(to_regprocedure(v_sig));
    if v_def ~ 'himmih_business_section_allowed\(\)' then
      continue; -- already applied
    end if;
    v_new := v_def;
    for v_edit in select e.* from console_business_edits e where e.signature = v_sig order by e.ord loop
      v_count := (length(v_new) - length(replace(v_new, v_edit.old_text, ''))) / length(v_edit.old_text);
      if v_count <> 1 then
        raise exception '% does not hold the text 20261107210000 edits exactly once (found %): %, refusing to replace it',
          v_sig, v_count, v_edit.old_text;
      end if;
      v_new := replace(v_new, v_edit.old_text, v_edit.new_text);
    end loop;
    insert into public.business_rollback_20261107210000 (signature, definition)
    values (v_sig, to_jsonb(v_def))
    on conflict (signature) do nothing;
    execute v_new;
  end loop;
end
$section$;

drop table console_business_edits;

-- Self-check ------------------------------------------------------------------------------------------------------------

do $check$
declare
  v_sig text;
  v_src text;
  v_count integer;
begin
  if has_function_privilege('anon', 'public.himmih_business_section_allowed()', 'execute')
     or has_function_privilege('authenticated', 'public.himmih_business_section_allowed()', 'execute')
     or has_function_privilege('anon', 'public.himmih_business_section_refuse_own(uuid,uuid,uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.himmih_business_section_refuse_own(uuid,uuid,uuid)', 'execute') then
    raise exception 'console business requests: the helpers must not be callable by clients';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.himmih_business_section_allowed()'::regprocedure;
  if v_src !~ 'worker_has_permission\(''himmih_business''\)' then
    raise exception 'console business requests: the helper must ask exactly the himmih_business permission';
  end if;

  -- The products' staff predicates are not widened.
  foreach v_sig in array array['public.business_is_staff()', 'public.business_is_admin()', 'public.ads_is_staff()',
                               'public.ads_is_admin()', 'public.business_require_staff(boolean)', 'public.ads_admin_require(boolean)'] loop
    select prosrc into v_src from pg_proc where oid = v_sig::regprocedure;
    if v_src ~ '(himmih_business|worker_has_permission|workers)' then
      raise exception 'console business requests: % must not know about workers', v_sig;
    end if;
  end loop;

  -- Exactly the 21 functions of the section accept the permission, and no other function does.
  select count(*) into v_count from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosrc ~ 'himmih_business_section_allowed\(\)';
  if v_count <> 21 then
    raise exception 'console business requests: % functions accept the section permission, 21 expected', v_count;
  end if;

  -- The section's functions: the permission, their own staff check still there, grants and definer as before.
  foreach v_sig in array array[
    'public.business_admin_plans()', 'public.business_admin_panfilo()', 'public.business_admin_queue()',
    'public.business_admin_verification_detail(uuid)', 'public.business_admin_partner_queue()',
    'public.business_admin_transfer_evidence(text[])', 'public.ads_admin_queue()',
    'public.ads_admin_list_manual_deposits(text,integer)', 'public.ads_admin_transfer_evidence(text[])',
    'public.business_admin_review_plan_request(uuid,boolean,text)', 'public.business_admin_review_credit_request(uuid,boolean,text)',
    'public.business_admin_review_verification(uuid,boolean,text)', 'public.business_admin_review_partner(uuid,text,text)',
    'public.business_admin_review_offer(uuid,text,text)',
    'public.ads_admin_confirm_manual_deposit(uuid,text,bigint,text,text,uuid,text)', 'public.ads_admin_reject_manual_deposit(uuid,text)',
    'public.ads_admin_review_campaign(uuid,text,text)', 'public.ads_admin_review_verification(uuid,boolean,text)',
    'public.ads_admin_resolve_report(uuid,text,text)'] loop
    select prosrc into v_src from pg_proc where oid = v_sig::regprocedure;
    if v_src !~ 'himmih_business_section_allowed\(\)' then
      raise exception 'console business requests: % does not accept the section permission', v_sig;
    end if;
    if v_src !~ '(business_require_staff|ads_admin_require)' then
      raise exception 'console business requests: % lost its staff check', v_sig;
    end if;
    if not has_function_privilege('authenticated', v_sig, 'execute') or has_function_privilege('anon', v_sig, 'execute') then
      raise exception 'console business requests: % grants are not as before', v_sig;
    end if;
    if not exists (select 1 from pg_proc p where p.oid = v_sig::regprocedure and p.prosecdef) then
      raise exception 'console business requests: % must stay security definer', v_sig;
    end if;
  end loop;

  -- Decisions: the conflict-of-interest rule and the worker's record.
  foreach v_sig in array array[
    'public.business_admin_review_plan_request(uuid,boolean,text)', 'public.business_admin_review_credit_request(uuid,boolean,text)',
    'public.business_admin_review_verification(uuid,boolean,text)', 'public.business_admin_review_partner(uuid,text,text)',
    'public.business_admin_review_offer(uuid,text,text)', 'public.ads_admin_review_campaign(uuid,text,text)',
    'public.ads_admin_review_verification(uuid,boolean,text)', 'public.ads_admin_resolve_report(uuid,text,text)'] loop
    select prosrc into v_src from pg_proc where oid = v_sig::regprocedure;
    if v_src !~ 'himmih_business_section_refuse_own\(' or v_src !~ 'worker_log_action\(''himmih_business''' then
      raise exception 'console business requests: % lacks the conflict check or the worker record', v_sig;
    end if;
  end loop;
  foreach v_sig in array array['public.ads_admin_confirm_manual_deposit(uuid,text,bigint,text,text,uuid,text)',
                               'public.ads_admin_reject_manual_deposit(uuid,text)'] loop
    select prosrc into v_src from pg_proc where oid = v_sig::regprocedure;
    if v_src !~ 'ad_account_members' or v_src !~ 'himmih_business_section_refuse_own\(' or v_src !~ 'worker_log_action\(''himmih_business''' then
      raise exception 'console business requests: % lost the separation of duties or lacks the worker record', v_sig;
    end if;
  end loop;

  -- The conservative exception: senior campaigns and ENTERPRISE verifications still ask an Ads administrator.
  select prosrc into v_src from pg_proc where oid = 'public.ads_admin_review_campaign(uuid,text,text)'::regprocedure;
  if v_src !~ 'requires_senior, false\) and not public\.ads_is_admin\(\)' then
    raise exception 'console business requests: a senior campaign must stay with an Ads administrator';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.ads_admin_review_verification(uuid,boolean,text)'::regprocedure;
  if v_src !~ '''ENTERPRISE_VERIFIED'' and not public\.ads_is_admin\(\)' then
    raise exception 'console business requests: an ENTERPRISE verification must stay with an Ads administrator';
  end if;

  -- The evidence: opened to the section for the three transfer sources only; both stay closed to clients.
  foreach v_sig in array array['public.transfer_evidence_staff_may(text)', 'public.transfer_evidence_staff_may_manage(text)'] loop
    select prosrc into v_src from pg_proc where oid = v_sig::regprocedure;
    if v_src !~ 'p_source in \(''ad_manual_deposits'', ''business_plan_requests'', ''business_credit_requests''\) then\s+v_ok := public\.himmih_business_section_allowed\(\);' then
      raise exception 'console business requests: % is not as intended', v_sig;
    end if;
    if has_function_privilege('authenticated', v_sig, 'execute') or has_function_privilege('anon', v_sig, 'execute') then
      raise exception 'console business requests: % must stay closed to clients', v_sig;
    end if;
  end loop;
end
$check$;
