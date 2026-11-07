-- HIMMIH Ads: money and inventory hardening (2026-11-07 HIMMIH Ads / Business audit).
--
-- Every gap below was confirmed against the live catalog on 2026-11-07. Each CREATE OR REPLACE starts
-- from the PRODUCTION body (pg_get_functiondef, identical to the local test databases) and changes only
-- what the gap needs; signatures, owners, SECURITY DEFINER, search_path and grants are kept
-- (CREATE OR REPLACE keeps the ACL). HIMMIH Business talent is in 20261107195100.
--
-- 1. A reversed card deposit kept funding delivery (ADS-MONEY-1). A refund (ads_record_payment_reversal,
--    which may take the balance below zero) pauses the campaigns, but the advertiser could resume them and
--    spend a reserve whose money was already back on the card: the resume branch checked only the status
--    and the end date, the lifecycle tick started APPROVED campaigns whatever the balance, and ingestion
--    billed while reserved_cents > 0. Now, while ad_ledger_accounts.available_cents < 0:
--      * ads_set_campaign_paused(…, false) refuses ('settle the negative balance', 22023);
--      * ads_lifecycle_tick() does not start the account's APPROVED campaigns;
--      * ads_ingest_events_v2() records views and clicks with reject_reason 'balance_negative' (never
--        billable), which ads_rollup_delivery() counts as an ordinary limit, not invalid traffic;
--      * ads_inventory_units() leaves the account's ads out of the shared inventory.
--    A deposit that brings the balance back to zero or above lifts every one of these by itself. No
--    legitimate caller is refused: an account with a non-negative balance passes every new test, and the
--    reversal path itself (ledger entries, balances the authorization suite asserts on) is unchanged.
--
-- 2. ads_ledger_post() answered a replay of an ADJUSTMENT with the opposite direction as a success
--    (ADS-MONEY-2): the replay comparison ignored the sign, so a -X correction posted with the key of an
--    earlier +X moved nothing and was not audited. The direction is now part of the comparison for
--    ADJUSTMENT ('idempotency key reused with different parameters'). Every other entry type is always
--    posted with direction 1 and is unaffected.
--
-- 3. No separation of duties on staff money tools (ADS-MONEY-3). An Ads administrator who is a member of
--    an advertiser account could confirm a bank-transfer deposit of that account (no transfer needed below
--    the bank-claim threshold) or credit it directly. ads_admin_money(), ads_admin_confirm_manual_deposit()
--    and ads_admin_reject_manual_deposit() now refuse (42501) an account the caller belongs to, and a
--    deposit request the caller made. The Ads admin screens and the suites use an administrator who is not
--    a member, so they keep working. Trade-off, on purpose: an administrator who also runs house ads needs
--    a second Ads administrator to fund that account.
--
-- 4. One verified bank claim could pay twice (ADS-MONEY-4): the Ads confirmation refused a claim only when
--    another Ads deposit held it, while the same claim may already have activated an AI plan. It now also
--    refuses a claim held by ai_subscriptions or named by an AI plan activation in financial_audit_logs
--    (an extension overwrites ai_subscriptions.payment_claim_id), guarded with to_regclass like the
--    existing payment_claims test. The mirror check in ai_admin_activate_subscription() is in 20261107193000_staff_powers.sql.
--
-- 5. A lost card dispute could not be recorded (ADS-MONEY-5). The payments module reverses Ads money only
--    on refunds; a dispute only holds the account, and both staff tools that could record the loss refuse
--    (the card-refund guard of ads_admin_money, and no negative balance for staff adjustments). New:
--    ads_admin_record_dispute_loss(p_payment_id, p_reason) lets an Ads administrator (ads_admin_require,
--    and the separation of duties above) record that the bank kept the money of a payment that was held
--    for a dispute (a 'payment.held' audit row of kind 'dispute' must exist). It runs the existing
--    ads_record_payment_reversal(…, 'dispute', …) path: cumulative and idempotent, may take the balance
--    below zero (which section 1 then enforces), marks the payment DISPUTED, pauses the campaigns and opens
--    a BILLING_REVIEW case. The automatic path (the provider's dispute outcome) is a Worker change and stays
--    a follow-up; nothing calls this function until the Ads admin screen and the Worker allowlist do.
--
-- 6. The anonymous ad inventory published every advertiser's auction inputs (ADS-DATA-01, ADS-DELIV-02):
--    public_ad_inventory() (anon, edge-cached at /api/public/ad-inventory) carried each unit's exact bid,
--    its 14-day impressions and clicks, today's budget pacing and its count of open reports — commercial
--    data of every advertiser, beyond what the DSA disclosure the endpoint exists for needs (advertiser,
--    creative, targeting). And one 'Not relevant to me' tap, or a handful of puppet accounts, filed reports
--    that cut an ad's weight without a floor before any review. ads_inventory_units() now computes the
--    reader-independent part of the auction in SQL (the same formula as src/lib/ads/auction.ts) and ships
--    only that weight: 'base_weight', in cents per viewable impression, and — so the deployed client
--    keeps ranking exactly as before — the same number as 'billing_event' 'CPM' with 'bid_cents' = weight
--    in thousandths of a cent. 'stats', 'pacing' and 'open_reports' are gone (the client reads them as
--    zero / null / zero, which is the neutral value of each factor). Reports of reason IRRELEVANT no
--    longer count (they stay in the staff queue), and the report factor never goes below 0.25. Billing is
--    unaffected: ads_ingest_events_v2 reads ad_sets, never this payload. The anon grant is kept on
--    purpose (the Worker reads it with the anon key; revoking it is the 2026-09-27 outage). Residual,
--    inherent to a draw made in the browser: each unit still carries one ranking weight.
--
-- ROLLBACK: re-apply the bodies of 20260924120100, 20260927090000, 20261005290000, 20261005320000 and
-- 20261106120100 for the functions listed above, and
--   drop function if exists public.ads_admin_record_dispute_loss(uuid, text);

set local lock_timeout = '5s';

-- 1. A reversed deposit stops funding delivery -------------------------------------------------

CREATE OR REPLACE FUNCTION public.ads_set_campaign_paused(p_account_id uuid, p_campaign_id uuid, p_paused boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_c public.ad_campaigns%rowtype;
  v_next text;
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  select * into v_c from public.ad_campaigns c where c.id = p_campaign_id and c.ad_account_id = p_account_id for update;
  if v_c.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if p_paused then
    if v_c.status not in ('ACTIVE', 'APPROVED', 'LIMITED') then
      raise exception 'ads: only a running or approved campaign can be paused' using errcode = '22023';
    end if;
    v_next := 'PAUSED';
  else
    if v_c.status <> 'PAUSED' then
      raise exception 'ads: this campaign is not paused' using errcode = '22023';
    end if;
    if v_c.end_at <= now() then
      raise exception 'ads: this campaign has ended' using errcode = '22023';
    end if;
    -- A card refund or a lost dispute can leave the account below zero; its reserve is then money the
    -- advertiser already has back. A deposit that brings the balance to zero or above lifts this.
    if coalesce((select l.available_cents from public.ad_ledger_accounts l where l.ad_account_id = p_account_id), 0) < 0 then
      raise exception 'ads: settle the negative balance before resuming this campaign' using errcode = '22023';
    end if;
    v_next := case when v_c.start_at <= now() then 'ACTIVE' else 'APPROVED' end;
  end if;
  update public.ad_campaigns set status = v_next, version = version + 1, updated_at = now() where id = v_c.id;
  perform public.ads_audit(case when p_paused then 'campaign.paused' else 'campaign.resumed' end,
    p_account_id, 'ad_campaign', v_c.id, jsonb_build_object('from', v_c.status, 'to', v_next));
  return jsonb_build_object('status', v_next);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ads_lifecycle_tick()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_row record;
  v_started integer := 0;
  v_completed integer := 0;
begin
  update public.ad_campaigns c set status = 'ACTIVE', updated_at = now(), version = version + 1
  from public.ad_accounts a
  where a.id = c.ad_account_id and c.status = 'APPROVED'
    and c.start_at <= now() and c.end_at > now()
    and a.verification_level not in ('SUSPENDED', 'RESTRICTED')
    and coalesce((select l.available_cents from public.ad_ledger_accounts l where l.ad_account_id = a.id), 0) >= 0;
  get diagnostics v_started = row_count;

  for v_row in
    select c.id, c.ad_account_id from public.ad_campaigns c
    where c.status in ('APPROVED', 'ACTIVE', 'PAUSED', 'LIMITED') and c.end_at <= now()
    order by c.end_at limit 500
  loop
    perform public.ads_release_remaining(v_row.id, 'release:end:' || v_row.id::text, 'Campaign ended');
    update public.ad_campaigns set status = 'COMPLETED', updated_at = now(), version = version + 1 where id = v_row.id;
    v_completed := v_completed + 1;
  end loop;

  delete from public.ads_sso_grants where expires_at < now() - interval '1 day';
  update public.ad_account_invitations set status = 'expired' where status = 'pending' and expires_at <= now();
  update public.ad_payments set status = 'EXPIRED', completed_at = now()
  where status = 'PENDING' and created_at < now() - interval '2 days';

  -- ADDED (delivery phase 1): turn reported impressions into metrics and ledger spend.
  perform public.ads_rollup_delivery();

  return jsonb_build_object('started', v_started, 'completed', v_completed);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ads_ingest_events_v2(p_user_id uuid, p_viewer_country text, p_events jsonb, p_preview boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_event     jsonb;
  v_unit      uuid;
  v_type      text;
  v_key       text;
  v_placement text;
  v_signals   jsonb;
  v_country   text := case when p_viewer_country ~ '^[A-Z]{2}$' then p_viewer_country end;
  v_row       record;
  v_reason    text;
  v_billable  boolean;
  v_seen      integer := 0;
  v_accepted  integer := 0;
  v_rejected  integer := 0;
  v_signup    timestamptz;
  v_minor     boolean := false;
  v_grace     integer := public.ads_setting_int('delivery.new_user_grace_days', 3);
  v_day_cap   integer := public.ads_setting_int('delivery.max_ads_per_day', 40);
  v_today     date := (now() at time zone 'utc')::date;
  v_is_staff  boolean := false;
begin
  if p_user_id is null then
    raise exception 'ads: sign in required' using errcode = '28000';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    raise exception 'ads: invalid events' using errcode = '22023';
  end if;
  if jsonb_array_length(p_events) > 50 then
    raise exception 'ads: too many events' using errcode = '22023';
  end if;

  select u.created_at into v_signup from auth.users u where u.id = p_user_id;
  if v_signup is null then
    raise exception 'ads: sign in required' using errcode = '28000';
  end if;
  select coalesce(p.birth_date > (current_date - interval '18 years')::date, false) into v_minor
    from public.profiles p where p.id = p_user_id;
  v_minor := coalesce(v_minor, false);
  if p_preview then
    v_is_staff := public.ads_user_is_staff(p_user_id);
  end if;

  for v_event in select * from jsonb_array_elements(p_events) loop
    v_seen := v_seen + 1;
    v_reason := null;
    v_billable := false;

    begin
      v_unit := nullif(v_event ->> 'unit_id', '')::uuid;
    exception when others then
      v_unit := null;
    end;
    v_type      := upper(coalesce(v_event ->> 'event_type', ''));
    v_key       := left(coalesce(v_event ->> 'idempotency_key', ''), 200);
    v_placement := upper(coalesce(v_event ->> 'placement', ''));
    v_signals   := case when jsonb_typeof(v_event -> 'signals') = 'object'
                         and octet_length((v_event -> 'signals')::text) <= 2048
                        then v_event -> 'signals' end;

    if v_unit is null or v_key = ''
       or v_type not in ('IMPRESSION', 'VIEWABLE', 'CLICK', 'LINK_CLICK', 'VIDEO_COMPLETE', 'NOT_RELEVANT')
       or v_placement not in ('FEED', 'SHORTS', 'STORIES', 'EXPLORE', 'SEARCH', 'PANFILO_SPONSORED') then
      v_rejected := v_rejected + 1;
      continue;                                  -- malformed: nothing to attribute it to
    end if;

    select u.id              as unit_id,
           u.status          as unit_status,
           s.id              as ad_set_id,
           s.placement_mode, s.placements, s.billing_event, s.frequency_cap_per_day, s.targeting,
           c.id              as campaign_id,
           c.ad_account_id   as account_id,
           c.status          as campaign_status,
           c.start_at, c.end_at, c.budget_type, c.budget_cents,
           cr.format, cr.review_status,
           acc.verification_level, acc.advertiser_type,
           coalesce(b.reserved_cents, 0) as reserved_cents,
           coalesce(la.available_cents, 0) as available_cents
      into v_row
      from public.ad_units u
      join public.ad_sets s       on s.id = u.ad_set_id
      join public.ad_campaigns c  on c.id = s.campaign_id
      join public.ad_creatives cr on cr.id = u.creative_id
      join public.ad_accounts acc on acc.id = c.ad_account_id
      left join public.ad_campaign_budgets b on b.campaign_id = c.id
      left join public.ad_ledger_accounts la on la.ad_account_id = c.ad_account_id
     where u.id = v_unit;

    if not found then
      v_rejected := v_rejected + 1;
      continue;                                  -- unknown unit: not ours to record
    end if;

    -- Order matters only for which reason is reported; any one of these blocks billing.
    if p_preview then
      v_reason := case when v_is_staff then 'preview' else 'preview_not_staff' end;
    elsif v_row.campaign_status not in ('ACTIVE', 'LIMITED') then
      v_reason := 'campaign_not_active';
    elsif v_row.start_at > now() or coalesce(v_row.end_at, 'infinity'::timestamptz) <= now() then
      v_reason := 'outside_schedule';
    elsif v_row.unit_status <> 'ACTIVE' then
      v_reason := 'ad_paused';
    elsif v_row.review_status <> 'APPROVED' then
      v_reason := 'creative_not_approved';
    elsif v_row.verification_level in ('SUSPENDED', 'RESTRICTED') then
      v_reason := 'account_restricted';
    elsif v_row.available_cents < 0 then
      v_reason := 'balance_negative';            -- a reversed deposit: the reserve is no longer funded
    elsif v_row.reserved_cents <= 0 then
      v_reason := 'budget_exhausted';
    elsif not public.ads_placement_flag(v_placement) then
      v_reason := 'placement_disabled';           -- the kill switch, effective immediately
    elsif not (v_placement = any (public.ads_unit_placements(v_row.placement_mode, v_row.placements, v_row.format, true))) then
      v_reason := 'placement_not_eligible';
    elsif v_row.targeting ? 'current_countries'
          and (v_country is null or not (v_row.targeting -> 'current_countries') ? v_country) then
      v_reason := 'outside_targeting';            -- Cloudflare's country, not the browser's word
    elsif v_signup > now() - make_interval(days => greatest(v_grace, 0)) then
      v_reason := 'new_user_grace';
    elsif v_minor and (public.ads_type_is_high_risk(v_row.advertiser_type)
          or exists (select 1 from jsonb_array_elements_text(coalesce(v_row.targeting -> 'contexts', '[]'::jsonb)) x
                     join public.ad_context_categories cc on cc.code = x where cc.high_risk)) then
      v_reason := 'restricted_audience';
    elsif v_type = 'LINK_CLICK' and not exists (
      select 1 from public.ad_delivery_events e
       where e.user_id = p_user_id and e.ad_unit_id = v_unit and e.placement = v_placement
         and e.event_type in ('IMPRESSION', 'VIEWABLE', 'CLICK')
         and e.created_at > now() - interval '24 hours'
    ) then
      v_reason := 'click_without_view';           -- a click on an ad this person was never shown here
    elsif v_type = 'LINK_CLICK' and exists (
      select 1 from public.ad_delivery_events e
       where e.user_id = p_user_id and e.ad_unit_id = v_unit
         and e.event_type = 'LINK_CLICK' and e.reject_reason is null
         and e.created_at >= v_today::timestamp at time zone 'utc'
    ) then
      v_reason := 'duplicate_click';              -- one counted click per person, ad and day
    elsif v_type = 'VIEWABLE' and (
      select count(*) from public.ad_delivery_events e
       where e.user_id = p_user_id and e.billable and e.event_type = 'VIEWABLE'
         and e.created_at >= v_today::timestamp at time zone 'utc'
    ) >= v_day_cap then
      v_reason := 'user_daily_cap';
    elsif v_type = 'VIEWABLE' and v_row.frequency_cap_per_day is not null and (
      select count(*) from public.ad_delivery_events e
       where e.user_id = p_user_id and e.ad_set_id = v_row.ad_set_id
         and e.billable and e.event_type = 'VIEWABLE'
         and e.created_at >= v_today::timestamp at time zone 'utc'
    ) >= v_row.frequency_cap_per_day then
      v_reason := 'frequency_cap';               -- may still have been on screen; not charged again
    elsif v_row.budget_type = 'DAILY'
          and public.ads_campaign_spend_on(v_row.campaign_id, v_today) >= coalesce(v_row.budget_cents, 0) then
      v_reason := 'daily_budget_reached';
    end if;

    -- Only the ad set's own billing event costs money: CPM pays for viewable impressions, CPC for
    -- clicks that actually leave for the advertiser's site. Everything else is reporting.
    v_billable := v_reason is null and (
      (v_row.billing_event = 'CPM' and v_type = 'VIEWABLE') or
      (v_row.billing_event = 'CPC' and v_type = 'LINK_CLICK')
    );

    insert into public.ad_delivery_events
      (ad_unit_id, ad_set_id, campaign_id, ad_account_id, user_id, event_type, placement,
       idempotency_key, billable, reject_reason, viewer_country, signals)
    values
      (v_unit, v_row.ad_set_id, v_row.campaign_id, v_row.account_id, p_user_id, v_type, v_placement,
       v_key, v_billable, v_reason, v_country, v_signals)
    on conflict (idempotency_key) do nothing;

    if found then
      if v_reason is null then v_accepted := v_accepted + 1; else v_rejected := v_rejected + 1; end if;
    end if;
  end loop;

  return jsonb_build_object('seen', v_seen, 'accepted', v_accepted, 'rejected', v_rejected);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ads_rollup_delivery()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_row        record;
  v_batch      text;
  v_amount     bigint;
  v_cap        bigint;
  v_charged    bigint;
  v_result     jsonb;
  v_groups     integer := 0;
  v_total      bigint := 0;
begin
  for v_row in
    -- One group per campaign, placement and UTC day. Bounded by the last event of ANY kind in the
    -- group, so a rejected event that follows the last billable one is still swept (v1 lesson).
    select e.campaign_id,
           e.ad_account_id,
           e.placement,
           (e.created_at at time zone 'utc')::date                                        as day,
           max(e.id)                                                                     as max_id,
           count(*) filter (where e.billable and e.event_type = 'VIEWABLE')              as billable_viewables,
           count(*) filter (where e.billable and e.event_type = 'LINK_CLICK')            as billable_clicks,
           count(*) filter (where e.reject_reason is null and e.event_type = 'IMPRESSION')     as impressions,
           count(*) filter (where e.reject_reason is null and e.event_type = 'VIEWABLE')       as viewables,
           count(*) filter (where e.reject_reason is null and e.event_type = 'LINK_CLICK')     as link_clicks,
           count(*) filter (where e.reject_reason is null and e.event_type = 'VIDEO_COMPLETE') as completions,
           -- Traffic that should not have reached the ad at all (wrong country, switched-off placement,
           -- paused ad, …) — a fraud/abuse signal. NOT the ordinary limits (an over-cap view was a real
           -- view that is simply not charged again) and not staff preview tests.
           count(*) filter (where e.reject_reason is not null
                              and e.reject_reason not like 'preview%'
                              and e.reject_reason not in ('frequency_cap', 'user_daily_cap', 'daily_budget_reached', 'budget_exhausted',
                                                         'duplicate_click', 'balance_negative')
                              -- The reader's "not relevant" is feedback, never traffic that should not have arrived.
                              and e.event_type <> 'NOT_RELEVANT') as invalid,
           s.billing_event,
           s.bid_cents,
           c.budget_type,
           c.budget_cents
      from public.ad_delivery_events e
      join public.ad_units u     on u.id = e.ad_unit_id
      join public.ad_sets s      on s.id = u.ad_set_id
      join public.ad_campaigns c on c.id = e.campaign_id
     where e.rolled_up_at is null
     group by e.campaign_id, e.ad_account_id, e.placement, (e.created_at at time zone 'utc')::date,
              s.billing_event, s.bid_cents, c.budget_type, c.budget_cents
     order by min(e.id)
     limit 500
  loop
    v_amount := case
      when v_row.billing_event = 'CPM' then ceil(v_row.billable_viewables * coalesce(v_row.bid_cents, 0) / 1000.0)::bigint
      when v_row.billing_event = 'CPC' then v_row.billable_clicks * coalesce(v_row.bid_cents, 0)
      else 0
    end;

    -- A daily budget is a ceiling for that day: whatever was delivered beyond it is free.
    if v_row.budget_type = 'DAILY' then
      v_cap := greatest(coalesce(v_row.budget_cents, 0) - public.ads_campaign_spend_on(v_row.campaign_id, v_row.day), 0);
      v_amount := least(v_amount, v_cap);
    end if;

    v_charged := 0;
    v_batch := 'deliv:' || v_row.campaign_id::text || ':' || v_row.placement || ':' || v_row.day::text || ':' || v_row.max_id::text;
    if v_amount > 0 then
      -- Capped at the campaign's reserve and idempotent on the batch id (see ads_record_spend).
      v_result := public.ads_record_spend(v_row.campaign_id, v_amount, v_batch);
      v_charged := coalesce((v_result ->> 'charged_cents')::bigint, 0);
    end if;

    insert into public.ad_daily_metrics
      (campaign_id, day, placement, ad_account_id, impressions, viewable_impressions, clicks,
       conversions, video_completions, spend_cents, invalid_events, updated_at)
    values
      (v_row.campaign_id, v_row.day, v_row.placement, v_row.ad_account_id, v_row.impressions, v_row.viewables,
       v_row.link_clicks, 0, v_row.completions, v_charged, v_row.invalid, now())
    on conflict (campaign_id, day, placement) do update set
      impressions          = public.ad_daily_metrics.impressions + excluded.impressions,
      viewable_impressions = public.ad_daily_metrics.viewable_impressions + excluded.viewable_impressions,
      clicks               = public.ad_daily_metrics.clicks + excluded.clicks,
      video_completions    = public.ad_daily_metrics.video_completions + excluded.video_completions,
      spend_cents          = public.ad_daily_metrics.spend_cents + excluded.spend_cents,
      invalid_events       = public.ad_daily_metrics.invalid_events + excluded.invalid_events,
      updated_at           = now();

    update public.ad_delivery_events
       set rolled_up_at = now()
     where campaign_id = v_row.campaign_id
       and placement = v_row.placement
       and (created_at at time zone 'utc')::date = v_row.day
       and rolled_up_at is null
       and id <= v_row.max_id;

    v_groups := v_groups + 1;
    v_total := v_total + v_charged;
  end loop;

  -- Same 90-day retention the Shorts view events keep.
  delete from public.ad_delivery_events where created_at < now() - interval '90 days';

  return jsonb_build_object('groups', v_groups, 'charged_cents', v_total);
end;
$function$;

-- 2. An adjustment replay must agree on its direction -------------------------------------------

CREATE OR REPLACE FUNCTION public.ads_ledger_post(p_account_id uuid, p_campaign_id uuid, p_type text, p_amount_cents bigint, p_idempotency_key text, p_event_id text DEFAULT NULL::text, p_reason text DEFAULT NULL::text, p_direction integer DEFAULT 1, p_allow_negative boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_acct public.ad_ledger_accounts%rowtype;
  v_budget public.ad_campaign_budgets%rowtype;
  v_existing public.ad_ledger_entries%rowtype;
  v_currency text;
  d_avail bigint := 0;
  d_res bigint := 0;
  d_spent bigint := 0;
  v_tx uuid;
begin
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'ads: amount must be positive' using errcode = '22023';
  end if;
  if p_direction not in (1, -1) then
    raise exception 'ads: invalid direction' using errcode = '22023';
  end if;

  select a.currency into v_currency from public.ad_accounts a where a.id = p_account_id;
  if v_currency is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;

  insert into public.ad_ledger_accounts (ad_account_id, currency) values (p_account_id, v_currency)
  on conflict (ad_account_id) do nothing;
  select * into v_acct from public.ad_ledger_accounts where ad_account_id = p_account_id for update;

  select * into v_existing from public.ad_ledger_entries e where e.idempotency_key = p_idempotency_key;
  if v_existing.id is not null then
    if v_existing.ad_account_id <> p_account_id or v_existing.entry_type <> p_type
       or v_existing.amount_cents <> p_amount_cents
       or v_existing.campaign_id is distinct from p_campaign_id
       or (p_type = 'ADJUSTMENT' and sign(v_existing.delta_available_cents) <> p_direction) then
      raise exception 'ads: idempotency key reused with different parameters' using errcode = '22023';
    end if;
    return jsonb_build_object('transaction_id', v_existing.transaction_id, 'replayed', true,
      'available_cents', v_acct.available_cents, 'reserved_cents', v_acct.reserved_cents);
  end if;

  if p_type in ('RESERVE', 'RELEASE', 'SPEND') then
    if p_campaign_id is null then
      raise exception 'ads: campaign required' using errcode = '22023';
    end if;
    select * into v_budget from public.ad_campaign_budgets b
    where b.campaign_id = p_campaign_id and b.ad_account_id = p_account_id for update;
    if v_budget.campaign_id is null then
      raise exception 'ads: campaign budget not found' using errcode = 'P0002';
    end if;
  end if;

  case p_type
    when 'DEPOSIT' then d_avail := p_amount_cents;
    when 'CREDIT' then d_avail := p_amount_cents;
    when 'RESERVE' then
      if v_acct.available_cents < p_amount_cents then
        raise exception 'ads: insufficient balance' using errcode = '22023';
      end if;
      d_avail := -p_amount_cents; d_res := p_amount_cents;
    when 'RELEASE' then
      if v_budget.reserved_cents < p_amount_cents then
        raise exception 'ads: release exceeds reserved funds' using errcode = '22023';
      end if;
      d_avail := p_amount_cents; d_res := -p_amount_cents;
    when 'SPEND' then
      if v_budget.reserved_cents < p_amount_cents then
        raise exception 'ads: spend exceeds reserved funds' using errcode = '22023';
      end if;
      d_res := -p_amount_cents; d_spent := p_amount_cents;
    when 'REFUND' then
      if not p_allow_negative and v_acct.available_cents < p_amount_cents then
        raise exception 'ads: refund exceeds available balance' using errcode = '22023';
      end if;
      d_avail := -p_amount_cents;
    when 'ADJUSTMENT' then
      d_avail := p_direction * p_amount_cents;
      if d_avail < 0 and not p_allow_negative and v_acct.available_cents < p_amount_cents then
        raise exception 'ads: adjustment exceeds available balance' using errcode = '22023';
      end if;
    else
      raise exception 'ads: invalid ledger entry type' using errcode = '22023';
  end case;

  update public.ad_ledger_accounts
     set available_cents = available_cents + d_avail,
         reserved_cents = reserved_cents + d_res,
         spent_cents = spent_cents + d_spent,
         deposited_cents = deposited_cents + case when p_type = 'DEPOSIT' then p_amount_cents else 0 end,
         updated_at = now()
   where ad_account_id = p_account_id
  returning * into v_acct;

  if v_budget.campaign_id is not null then
    update public.ad_campaign_budgets
       set reserved_cents = reserved_cents + d_res,
           spent_cents = spent_cents + d_spent,
           updated_at = now()
     where campaign_id = p_campaign_id;
  end if;

  insert into public.ad_ledger_entries (
    ad_account_id, campaign_id, entry_type, amount_cents, currency,
    delta_available_cents, delta_reserved_cents, delta_spent_cents,
    available_after_cents, reserved_after_cents,
    event_id, idempotency_key, actor_id, reason
  ) values (
    p_account_id, p_campaign_id, p_type, p_amount_cents, v_currency,
    d_avail, d_res, d_spent, v_acct.available_cents, v_acct.reserved_cents,
    p_event_id, p_idempotency_key, auth.uid(), p_reason
  ) returning transaction_id into v_tx;

  return jsonb_build_object('transaction_id', v_tx, 'replayed', false,
    'available_cents', v_acct.available_cents, 'reserved_cents', v_acct.reserved_cents);
end;
$function$;

-- 3 and 4. Separation of duties, and one bank claim for one delivery -----------------------------

CREATE OR REPLACE FUNCTION public.ads_admin_money(p_account_id uuid, p_type text, p_direction integer, p_amount_cents bigint, p_reason text, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_post jsonb;
begin
  perform public.ads_admin_require(true);
  if p_type not in ('CREDIT', 'ADJUSTMENT', 'REFUND') then
    raise exception 'ads: invalid operation' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 10000000 then
    raise exception 'ads: amount out of range' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 or char_length(p_reason) > 500 then
    raise exception 'ads: a reason is required' using errcode = '22023';
  end if;
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{16,64}$' then
    raise exception 'ads: invalid idempotency key' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ad_accounts a where a.id = p_account_id) then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  -- Separation of duties: staff never move money on an account they belong to.
  if exists (select 1 from public.ad_account_members m where m.ad_account_id = p_account_id and m.user_id = auth.uid()) then
    raise exception 'ads: staff cannot move money on an account they belong to' using errcode = '42501';
  end if;
  -- Card-funded and not yet fully reversed: a payment whose reversal is still possible at the provider.
  if p_type = 'REFUND' and exists (
    select 1 from public.ad_payments p
    where p.ad_account_id = p_account_id
      and p.status in ('SUCCEEDED', 'DISPUTED', 'REFUNDED')
      and p.refunded_cents < p.amount_cents
      and coalesce(p.completed_at, p.created_at) > now() - make_interval(days => public.ads_setting_int('billing.card_refund_hold_days', 120)::integer)
  ) then
    raise exception 'ads: refund of a card-funded balance goes through the payments panel' using errcode = '22023';
  end if;

  v_post := public.ads_ledger_post(p_account_id, null, p_type, p_amount_cents, 'staff:' || p_idempotency_key,
    null, btrim(p_reason), case when p_type = 'ADJUSTMENT' then coalesce(p_direction, 1) else 1 end);
  if not (v_post ->> 'replayed')::boolean then
    perform public.ads_audit('billing.' || lower(p_type), p_account_id, 'ad_ledger_entry', (v_post ->> 'transaction_id')::uuid,
      jsonb_build_object('amount_cents', p_amount_cents, 'direction', coalesce(p_direction, 1)), 'staff');
  end if;
  return v_post;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ads_admin_confirm_manual_deposit(p_deposit_id uuid, p_idempotency_key text, p_received_cents bigint, p_received_currency text, p_payer_reference text, p_payment_claim_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_row public.ad_manual_deposits%rowtype;
  v_threshold bigint := public.ads_setting_int('billing.manual_deposit_claim_required_cents', 100000);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_payer text := nullif(btrim(coalesce(p_payer_reference, '')), '');
  v_claim_ok boolean;
  v_post jsonb;
begin
  perform public.ads_admin_require(true);
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{16,64}$' then
    raise exception 'ads: invalid idempotency key' using errcode = '22023';
  end if;
  if char_length(coalesce(v_note, '')) > 500 then
    raise exception 'ads: note is too long' using errcode = '22023';
  end if;
  select * into v_row from public.ad_manual_deposits d where d.id = p_deposit_id for update;
  if v_row.id is null then
    raise exception 'ads: bank transfer request not found' using errcode = 'P0002';
  end if;
  if v_row.status = 'CONFIRMED' then
    return jsonb_build_object('ok', true, 'replayed', true);
  end if;
  if v_row.status <> 'PENDING' then
    raise exception 'ads: bank transfer request already handled' using errcode = '22023';
  end if;
  -- Separation of duties: a request of an account the administrator belongs to (or made) is handled by another one.
  if v_row.requested_by = auth.uid() or exists (
       select 1 from public.ad_account_members m where m.ad_account_id = v_row.ad_account_id and m.user_id = auth.uid()) then
    raise exception 'ads: a deposit of an account you belong to must be handled by another administrator' using errcode = '42501';
  end if;
  if p_received_cents is null or p_received_cents <= 0 or p_received_cents > v_row.amount_cents
     or p_received_currency is null or upper(p_received_currency) is distinct from v_row.currency then
    raise exception 'ads: the received amount does not match the request' using errcode = '22023';
  end if;

  if p_payment_claim_id is null and p_received_cents >= v_threshold then
    raise exception 'ads: a verified bank claim is required for this amount' using errcode = '22023';
  end if;
  if p_payment_claim_id is not null then
    if exists (select 1 from public.ad_manual_deposits d where d.payment_claim_id = p_payment_claim_id and d.id <> v_row.id) then
      raise exception 'ads: a verified bank claim is required for this amount' using errcode = '22023';
    end if;
    -- payment_claims belongs to the platform schema; where it exists the claim must be verified, the
    -- requester's own, and for exactly the money that arrived.
    if to_regclass('public.payment_claims') is not null then
      execute 'select exists (select 1 from public.payment_claims c where c.id = $1 and c.status = ''verified'' and c.user_id = $2 '
              'and upper(c.currency) = $3 and round(c.amount_claimed * 100) = $4)'
        into v_claim_ok using p_payment_claim_id, v_row.requested_by, v_row.currency, p_received_cents;
      if not coalesce(v_claim_ok, false) then
        raise exception 'ads: a verified bank claim is required for this amount' using errcode = '22023';
      end if;
    end if;
    -- One verified transfer backs one delivery: a claim that already activated an AI plan pays nothing here.
    -- An AI plan extension overwrites ai_subscriptions.payment_claim_id, so the activation audit trail
    -- (financial_audit_logs 'ai_subscription_activated', the record ai_admin_activate_subscription reads
    -- too) is consulted as well.
    if to_regclass('public.ai_subscriptions') is not null then
      execute 'select exists (select 1 from public.ai_subscriptions s where s.payment_claim_id = $1)'
        into v_claim_ok using p_payment_claim_id;
      if not coalesce(v_claim_ok, false) and to_regclass('public.financial_audit_logs') is not null then
        execute 'select exists (select 1 from public.financial_audit_logs l where l.action = ''ai_subscription_activated'' '
                'and l.metadata ->> ''payment_claim_id'' = $1::text)'
          into v_claim_ok using p_payment_claim_id;
      end if;
      if coalesce(v_claim_ok, false) then
        raise exception 'ads: this bank claim already paid for something else' using errcode = '22023';
      end if;
    end if;
  end if;

  v_post := public.ads_ledger_post(v_row.ad_account_id, null, 'DEPOSIT', p_received_cents,
    'manual-deposit:' || v_row.id::text, v_row.reference, 'Bank transfer deposit', 1);
  update public.ad_manual_deposits
     set status = 'CONFIRMED', received_cents = p_received_cents, received_currency = upper(p_received_currency),
         payer_reference = v_payer, payment_claim_id = p_payment_claim_id,
         ledger_transaction_id = (v_post ->> 'transaction_id')::uuid,
         handled_by = auth.uid(), handled_at = now(), handled_note = v_note, updated_at = now()
   where id = v_row.id;
  perform public.ads_audit('manual_deposit.confirmed', v_row.ad_account_id, 'ad_manual_deposit', v_row.id,
    jsonb_build_object('requested_cents', v_row.amount_cents, 'received_cents', p_received_cents, 'reference', v_row.reference), 'staff');
  return jsonb_build_object('ok', true, 'replayed', false);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ads_admin_reject_manual_deposit(p_deposit_id uuid, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_row public.ad_manual_deposits%rowtype;
  v_note text := btrim(coalesce(p_note, ''));
begin
  perform public.ads_admin_require(true);
  if char_length(v_note) < 5 or char_length(v_note) > 500 then
    raise exception 'ads: explain the rejection to the advertiser' using errcode = '22023';
  end if;
  select * into v_row from public.ad_manual_deposits d where d.id = p_deposit_id for update;
  if v_row.id is null then
    raise exception 'ads: bank transfer request not found' using errcode = 'P0002';
  end if;
  if v_row.status <> 'PENDING' then
    raise exception 'ads: bank transfer request already handled' using errcode = '22023';
  end if;
  -- Separation of duties: a request of an account the administrator belongs to (or made) is handled by another one.
  if v_row.requested_by = auth.uid() or exists (
       select 1 from public.ad_account_members m where m.ad_account_id = v_row.ad_account_id and m.user_id = auth.uid()) then
    raise exception 'ads: a deposit of an account you belong to must be handled by another administrator' using errcode = '42501';
  end if;
  update public.ad_manual_deposits
     set status = 'REJECTED', handled_by = auth.uid(), handled_at = now(), handled_note = v_note, updated_at = now()
   where id = v_row.id;
  perform public.ads_audit('manual_deposit.rejected', v_row.ad_account_id, 'ad_manual_deposit', v_row.id,
    jsonb_build_object('reference', v_row.reference), 'staff');
  return jsonb_build_object('ok', true);
end;
$function$;

-- 6. The shared inventory carries one weight per ad, not the auction inputs ------------------------

CREATE OR REPLACE FUNCTION public.ads_inventory_units(p_preview boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select coalesce(jsonb_agg(q.row_json order by q.weight_milli desc, q.created_at desc), '[]'::jsonb)
    from (
      select jsonb_build_object(
               'id', u.id,
               'ad_set_id', s.id,
               'advertiser', jsonb_build_object(
                 'id', acc.id,
                 'name', acc.name,
                 'verified', acc.verification_level in ('BASIC_VERIFIED', 'BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED')),
               'format', cr.format,
               'headline', cr.headline,
               'body', cr.primary_text,
               'cta', cr.cta,
               'destination_url', cr.destination_url,
               'destination_host', cr.destination_host,
               'image', case when ma.media_key is not null and ma.media_type like 'image/%'
                             then jsonb_build_object('url', '/media/' || ma.media_key, 'width', ma.width, 'height', ma.height) end,
               'video', case when ma.media_type = 'video/mp4' and pa.media_key is not null
                             then jsonb_build_object('url', '/media/' || ma.media_key, 'poster', '/media/' || pa.media_key,
                                                     'width', ma.width, 'height', ma.height, 'duration_ms', ma.duration_ms) end,
               'placements', to_jsonb(pl.codes),
               -- The auction's reader-independent weight (bid x estimated click rate x pacing x quality), in
               -- thousandths of a cent per viewable impression, computed here so no client sees a
               -- competitor's bid, click rate, budget pacing or report count. 'billing_event' 'CPM' with
               -- 'bid_cents' = the weight keeps the deployed client's arithmetic (bid / 1000) identical to
               -- 'base_weight'; neither is the advertiser's bid. What is actually billed is decided by
               -- ads_ingest_events_v2 from ad_sets, never from this payload.
               'base_weight', round(w.weight_milli / 1000.0, 3),
               'billing_event', 'CPM',
               'bid_cents', w.weight_milli,
               'frequency_cap_per_day', s.frequency_cap_per_day,
               'targeting', jsonb_build_object(
                 'destinations', coalesce(s.targeting -> 'destination_countries', '[]'::jsonb),
                 'viewer_countries', coalesce(s.targeting -> 'current_countries', '[]'::jsonb),
                 'languages', coalesce(s.targeting -> 'languages', '[]'::jsonb),
                 'contexts', coalesce(s.targeting -> 'contexts', '[]'::jsonb)),
               'high_risk', public.ads_type_is_high_risk(acc.advertiser_type)
                 or exists (select 1 from jsonb_array_elements_text(coalesce(s.targeting -> 'contexts', '[]'::jsonb)) x
                            join public.ad_context_categories cc on cc.code = x where cc.high_risk),
               'preview', p_preview and not (c.status in ('ACTIVE', 'LIMITED') and cr.review_status = 'APPROVED'),
               'created_at', u.created_at) as row_json,
             u.created_at,
             w.weight_milli
        from public.ad_units u
        join public.ad_sets s        on s.id = u.ad_set_id
        join public.ad_campaigns c   on c.id = s.campaign_id
        join public.ad_creatives cr  on cr.id = u.creative_id
        join public.ad_accounts acc  on acc.id = c.ad_account_id
        left join public.ad_media_assets ma on ma.id = cr.media_asset_id
        left join public.ad_media_assets pa on pa.id = ma.poster_asset_id
        left join public.ad_campaign_budgets b on b.campaign_id = c.id
        left join lateral (
          select sum(dm.viewable_impressions) as viewable, sum(dm.clicks) as clicks
            from public.ad_daily_metrics dm
           where dm.campaign_id = c.id
             and dm.day >= (now() at time zone 'utc')::date - 13
        ) st on true
        left join public.ad_ledger_accounts la on la.ad_account_id = c.ad_account_id
        -- Open quality and safety reports. 'Not relevant to me' is a personal preference, already honoured
        -- by hiding the ad for that reader; it stays in the staff queue but never lowers delivery.
        left join lateral (
          select count(*) as n from public.ad_unit_reports r
           where r.ad_unit_id = u.id and r.status = 'OPEN' and r.reason <> 'IRRELEVANT'
        ) rp on true
        -- Today's share of a DAILY budget already spent (0..1); null for a lifetime budget.
        cross join lateral (
          select case when c.budget_type = 'DAILY' and coalesce(c.budget_cents, 0) > 0
                      then least(1, public.ads_campaign_spend_on(c.id, (now() at time zone 'utc')::date)::numeric
                                    / c.budget_cents) end as pacing,
                 extract(epoch from (now() at time zone 'utc')::time)::numeric / 86400 as day_fraction
        ) pc
        -- The same formula as src/lib/ads/auction.ts (prior click rate 0.01 worth 200 impressions, pacing
        -- never below 0.1), with the report signal floored at 0.25 so reports alone cannot silence an ad
        -- before staff review them.
        cross join lateral (
          select greatest(1, least(1000000, round(
                   (case when s.billing_event = 'CPM' then s.bid_cents / 1000.0
                         else s.bid_cents * least(1, (coalesce(st.clicks, 0) + 0.01 * 200) / (coalesce(st.viewable, 0) + 200.0)) end)
                 * (case when pc.pacing is null or pc.pacing <= pc.day_fraction then 1
                         else greatest(0.1, least(1, greatest(0, 1 - pc.pacing) / greatest(0.02, 1 - pc.day_fraction))) end)
                 * greatest(0.25, 1.0 / (1 + coalesce(rp.n, 0)))
                 * 1000)))::bigint as weight_milli
        ) w
        cross join lateral (
          select public.ads_unit_placements(s.placement_mode, s.placements, cr.format, p_preview) as codes
        ) pl
       where u.status = 'ACTIVE'
         and acc.verification_level not in ('SUSPENDED', 'RESTRICTED')
         and cardinality(pl.codes) > 0
         and (
           (not p_preview
             and c.status in ('ACTIVE', 'LIMITED')
             and cr.review_status = 'APPROVED'
             and c.start_at <= now()
             and coalesce(c.end_at, 'infinity'::timestamptz) > now()
             and coalesce(b.reserved_cents, 0) > 0
             and coalesce(la.available_cents, 0) >= 0
             and (c.budget_type is distinct from 'DAILY'
                  or public.ads_campaign_spend_on(c.id, (now() at time zone 'utc')::date) < coalesce(c.budget_cents, 0)))
           or (p_preview
             and c.status in ('ACTIVE', 'LIMITED', 'APPROVED', 'PENDING_REVIEW')
             and cr.review_status <> 'REJECTED'
             and coalesce(c.end_at, 'infinity'::timestamptz) > now())
         )
       order by w.weight_milli desc, u.created_at desc
       limit 100
    ) q;
$function$;

-- 5. Recording a lost dispute ------------------------------------------------------------------

create or replace function public.ads_admin_record_dispute_loss(p_payment_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_p public.ad_payments%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_out jsonb;
begin
  perform public.ads_admin_require(true);
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'ads: a reason is required' using errcode = '22023';
  end if;
  select * into v_p from public.ad_payments p where p.id = p_payment_id;
  if v_p.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.ad_account_members m where m.ad_account_id = v_p.ad_account_id and m.user_id = auth.uid()) then
    raise exception 'ads: staff cannot move money on an account they belong to' using errcode = '42501';
  end if;
  -- Only a payment the provider reported as disputed (ads_hold_account wrote this row when it held the account).
  if not exists (select 1 from public.ad_audit_logs l
                 where l.ad_account_id = v_p.ad_account_id
                   and l.action = 'payment.held' and l.target_type = 'ad_payment' and l.target_id = v_p.id
                   and l.metadata ->> 'kind' = 'dispute') then
    raise exception 'ads: this payment has no dispute on record' using errcode = '22023';
  end if;

  -- Cumulative and idempotent: a second call, or a later refund of the same payment, reverses nothing twice.
  v_out := public.ads_record_payment_reversal(v_p.id, v_p.amount_cents, 'dispute', 'staff-dispute-loss:' || v_p.id::text);
  if not coalesce((v_out ->> 'ok')::boolean, false) then
    raise exception 'ads: this payment cannot be reversed (%)', coalesce(v_out ->> 'reason', 'unknown') using errcode = '22023';
  end if;
  if not coalesce((v_out ->> 'replayed')::boolean, false) then
    perform public.ads_audit('billing.dispute_lost', v_p.ad_account_id, 'ad_payment', v_p.id,
      jsonb_build_object('reversed_cents', v_out -> 'reversed_cents', 'reason', v_reason), 'staff');
  end if;
  return v_out || jsonb_build_object('available_cents',
    (select l.available_cents from public.ad_ledger_accounts l where l.ad_account_id = v_p.ad_account_id));
end;
$function$;

revoke all on function public.ads_admin_record_dispute_loss(uuid, text) from public, anon;
grant execute on function public.ads_admin_record_dispute_loss(uuid, text) to authenticated, service_role;

-- Self-check: the migration aborts unless every gap is closed.
do $check$
declare
  v_src text;
begin
  select prosrc into v_src from pg_proc where oid = 'public.ads_set_campaign_paused(uuid,uuid,boolean)'::regprocedure;
  if v_src !~ 'settle the negative balance' then
    raise exception 'ads hardening: a campaign of an account in the red can still be resumed';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.ads_lifecycle_tick()'::regprocedure;
  if v_src !~ 'available_cents' then
    raise exception 'ads hardening: the lifecycle tick still starts campaigns of an account in the red';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.ads_ingest_events_v2(uuid,text,jsonb,boolean)'::regprocedure;
  if v_src !~ 'balance_negative' then
    raise exception 'ads hardening: ingestion still bills an account in the red';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.ads_rollup_delivery()'::regprocedure;
  if v_src !~ 'balance_negative' then
    raise exception 'ads hardening: the rollup counts an account in the red as invalid traffic';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.ads_ledger_post(uuid,uuid,text,bigint,text,text,text,integer,boolean)'::regprocedure;
  if v_src !~ 'sign\(v_existing\.delta_available_cents\) <> p_direction' then
    raise exception 'ads hardening: an adjustment replay still ignores its direction';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.ads_admin_money(uuid,text,integer,bigint,text,text)'::regprocedure;
  if v_src !~ 'ad_account_members' then
    raise exception 'ads hardening: ads_admin_money lacks the separation of duties';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.ads_admin_confirm_manual_deposit(uuid,text,bigint,text,text,uuid,text)'::regprocedure;
  if v_src !~ 'ad_account_members' or v_src !~ 'ai_subscriptions' or v_src !~ 'ai_subscription_activated' then
    raise exception 'ads hardening: ads_admin_confirm_manual_deposit lacks its guards';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.ads_admin_reject_manual_deposit(uuid,text)'::regprocedure;
  if v_src !~ 'ad_account_members' then
    raise exception 'ads hardening: ads_admin_reject_manual_deposit lacks the separation of duties';
  end if;
  select prosrc into v_src from pg_proc where oid = 'public.ads_inventory_units(boolean)'::regprocedure;
  if v_src ~ '''(open_reports|stats|pacing)''' or v_src ~ '''bid_cents'', s\.bid_cents' or v_src !~ 'base_weight'
     or v_src !~ 'IRRELEVANT' or v_src !~ 'available_cents' then
    raise exception 'ads hardening: the shared inventory still carries the auction inputs';
  end if;
  if has_function_privilege('anon', 'public.ads_admin_record_dispute_loss(uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.ads_inventory_units(boolean)', 'execute')
     or not has_function_privilege('anon', 'public.public_ad_inventory()', 'execute') then
    raise exception 'ads hardening: grants are not as intended';
  end if;
end
$check$;
