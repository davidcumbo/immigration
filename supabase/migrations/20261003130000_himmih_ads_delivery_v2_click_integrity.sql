-- HIMMIH Ads — delivery v2, click integrity (follows 20261003120000).
--
-- CPC bills the click that leaves for the advertiser's site (LINK_CLICK). Two rules every serious ad
-- network applies to such clicks, now applied at ingestion:
--   * click_without_view — a LINK_CLICK counts only if the same person was recorded seeing or tapping
--     that ad, on that placement, in the last 24 hours. A click that arrives out of nowhere (a script
--     replaying the detail page's link) is recorded, never billed, and counted as invalid traffic.
--   * duplicate_click — one counted LINK_CLICK per person, ad and UTC day. Repeat clicks are recorded
--     and not billed; they are ordinary behaviour, not fraud, so they are NOT counted as invalid.
--
-- Also: the inventory now carries the advertiser's id (the ad account), so a reader can hide every
-- ad from one advertiser, not only one ad. An ad account id is no secret — the DSA requires the
-- advertiser to be identified on every ad — and it never leads to anything but that advertiser's ads.
--
-- Indexes: v2 looks events up by (user, unit) over ALL events (the click checks above) and sweeps
-- every un-rolled-up event (not only billable ones), so the two v1 partial indexes are replaced.

create index if not exists ad_delivery_events_user_unit_idx
  on public.ad_delivery_events (user_id, ad_unit_id, created_at);
create index if not exists ad_delivery_events_pending_idx
  on public.ad_delivery_events (id) where rolled_up_at is null;
drop index if exists public.ad_delivery_events_cap_idx;
drop index if exists public.ad_delivery_events_rollup_idx;


-- Inventory units: + advertiser.id
create or replace function public.ads_inventory_units(p_preview boolean)
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select coalesce(jsonb_agg(q.row_json order by q.created_at desc), '[]'::jsonb)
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
               'video', null,
               'placements', to_jsonb(pl.codes),
               'billing_event', s.billing_event,
               'bid_cents', s.bid_cents,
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
             u.created_at
        from public.ad_units u
        join public.ad_sets s        on s.id = u.ad_set_id
        join public.ad_campaigns c   on c.id = s.campaign_id
        join public.ad_creatives cr  on cr.id = u.creative_id
        join public.ad_accounts acc  on acc.id = c.ad_account_id
        left join public.ad_media_assets ma on ma.id = cr.media_asset_id
        left join public.ad_campaign_budgets b on b.campaign_id = c.id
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
             and (c.budget_type is distinct from 'DAILY'
                  or public.ads_campaign_spend_on(c.id, (now() at time zone 'utc')::date) < coalesce(c.budget_cents, 0)))
           or (p_preview
             and c.status in ('ACTIVE', 'LIMITED', 'APPROVED', 'PENDING_REVIEW')
             and cr.review_status <> 'REJECTED'
             and coalesce(c.end_at, 'infinity'::timestamptz) > now())
         )
       order by u.created_at desc
       limit 100
    ) q;
$$;

revoke all on function public.ads_inventory_units(boolean) from public, anon, authenticated;

-- Ingestion: + click_without_view, duplicate_click
create or replace function public.ads_ingest_events_v2(
  p_user_id uuid,
  p_viewer_country text,
  p_events jsonb,
  p_preview boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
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
       or v_type not in ('IMPRESSION', 'VIEWABLE', 'CLICK', 'LINK_CLICK', 'VIDEO_COMPLETE')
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
           coalesce(b.reserved_cents, 0) as reserved_cents
      into v_row
      from public.ad_units u
      join public.ad_sets s       on s.id = u.ad_set_id
      join public.ad_campaigns c  on c.id = s.campaign_id
      join public.ad_creatives cr on cr.id = u.creative_id
      join public.ad_accounts acc on acc.id = c.ad_account_id
      left join public.ad_campaign_budgets b on b.campaign_id = c.id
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
$$;

revoke all on function public.ads_ingest_events_v2(uuid, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.ads_ingest_events_v2(uuid, text, jsonb, boolean) to service_role;

-- Rollup: a duplicate click is not invalid traffic
create or replace function public.ads_rollup_delivery()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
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
                                                         'duplicate_click')) as invalid,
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
$$;

revoke all on function public.ads_rollup_delivery() from public, anon, authenticated;
