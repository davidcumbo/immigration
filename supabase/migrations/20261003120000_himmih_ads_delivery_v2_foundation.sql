-- HIMMIH Ads — delivery v2, phase 0: the foundation every placement shares, and the FEED repaired.
--
-- Delivery v1 (20260927090000 + 20260927180000) could not work end to end, for reasons measured
-- against production on 2026-10-03:
--   * `/api/public/ads` returned 500: the Worker calls `public_feed_ads()` with the ANON key, and the
--     function was granted to `service_role` only.
--   * Country targeting was compared client-side as an ISO code (`PT`) against the profile's free-text
--     country (`Portugal`) — never equal — and a list of 2+ countries was not compared at all.
--   * Languages, destinations and contexts never left the database, so they were never applied.
--   * The frequency cap counted per AD, while the Manager promises "per person per day" for the ad
--     set; a daily budget was never enforced (a DAILY campaign could spend its total in one day);
--     a LIMITED (approved-with-limits) campaign was never served or billed.
--   * A tap was billed as a CPC click although it only opens HIMMIH's own ad page.
--
-- What this migration adds, in the order of the sections below:
--   1. `ad_sets.placement_mode` — AUTO follows every placement as it opens (Meta's Advantage+).
--   2. `ad_delivery_events` v2 columns: ad set, viewer country, client signals; LINK_CLICK and
--      VIDEO_COMPLETE; every placement.
--   3. Shared helpers: placement flag, eligible placements for a unit, today's spend.
--   4. `public_ad_inventory()` / `ads_inventory_preview(user)` — ONE payload for every surface.
--   5. `ads_ingest_events_v2(user, viewer_country, events, preview)` — service_role only: the
--      viewer's country comes from Cloudflare via the Worker, never from the browser.
--   6. `ads_rollup_delivery()` v2 — per campaign, placement AND day; a DAILY budget is a hard
--      ceiling per day (excess delivery is free); valid events only in the metrics.
--   7. Ad reports (`ad_unit_reports`, staff-only) and the staff actions on them.
--   8. Placement mode in save/submit/read functions; submission validates placement/format fit.
--
-- Nothing here turns delivery on: every placement still needs its `ads.*` flag. The flags are
-- checked at selection AND at ingestion, so switching one off stops billing immediately even
-- while a cached inventory is still being shown (up to ~5 minutes at the edge).

-- ---------------------------------------------------------------------------------------
-- 1. Placement mode
-- ---------------------------------------------------------------------------------------

alter table public.ad_sets
  add column if not exists placement_mode text not null default 'MANUAL';
alter table public.ad_sets drop constraint if exists ad_sets_placement_mode_check;
alter table public.ad_sets add constraint ad_sets_placement_mode_check
  check (placement_mode in ('AUTO', 'MANUAL'));

-- ---------------------------------------------------------------------------------------
-- 2. Delivery events v2
-- ---------------------------------------------------------------------------------------

alter table public.ad_delivery_events
  add column if not exists ad_set_id uuid references public.ad_sets(id) on delete cascade,
  add column if not exists viewer_country text,
  add column if not exists signals jsonb;

alter table public.ad_delivery_events drop constraint if exists ad_delivery_events_event_type_check;
alter table public.ad_delivery_events add constraint ad_delivery_events_event_type_check
  check (event_type in ('IMPRESSION', 'VIEWABLE', 'CLICK', 'LINK_CLICK', 'VIDEO_COMPLETE'));

alter table public.ad_delivery_events drop constraint if exists ad_delivery_events_placement_check;
alter table public.ad_delivery_events add constraint ad_delivery_events_placement_check
  check (placement in ('FEED', 'SHORTS', 'STORIES', 'EXPLORE', 'SEARCH', 'PANFILO_SPONSORED'));

alter table public.ad_delivery_events drop constraint if exists ad_delivery_events_viewer_country_check;
alter table public.ad_delivery_events add constraint ad_delivery_events_viewer_country_check
  check (viewer_country is null or viewer_country ~ '^[A-Z]{2}$');

-- What the client says it matched on (destination, languages, context). Kept as evidence for a
-- dispute, never trusted for billing — bounded so a client cannot use it to bloat the table.
alter table public.ad_delivery_events drop constraint if exists ad_delivery_events_signals_check;
alter table public.ad_delivery_events add constraint ad_delivery_events_signals_check
  check (signals is null or (jsonb_typeof(signals) = 'object' and octet_length(signals::text) <= 2048));

update public.ad_delivery_events e set ad_set_id = u.ad_set_id
  from public.ad_units u where u.id = e.ad_unit_id and e.ad_set_id is null;

-- The per-person-per-day cap is counted per AD SET (what the Manager promises), and the per-person
-- daily ceiling across all ads; both are looked up on every ingested event.
create index if not exists ad_delivery_events_set_cap_idx
  on public.ad_delivery_events (user_id, ad_set_id, created_at) where billable;

-- ---------------------------------------------------------------------------------------
-- 3. Shared helpers (service-side only)
-- ---------------------------------------------------------------------------------------

-- Each placement's kill switch, by placement code.
create or replace function public.ads_placement_flag(p_code text)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select public.ads_flag(case p_code
    when 'FEED' then 'ads.feed'
    when 'SHORTS' then 'ads.shorts'
    when 'STORIES' then 'ads.stories'
    when 'EXPLORE' then 'ads.explore'
    when 'SEARCH' then 'ads.search'
    when 'PANFILO_SPONSORED' then 'ads.panfilo'
    else '' end);
$$;

-- Where ONE unit may be shown right now: the ad set's own list (or, in AUTO mode, every placement
-- open for booking), narrowed to the placements that can render the creative's format, narrowed to
-- the placements switched on. `p_ignore_flags` is for the staff preview only.
create or replace function public.ads_unit_placements(p_mode text, p_placements text[], p_format text, p_ignore_flags boolean default false)
returns text[]
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select coalesce(array_agg(ap.code order by ap.sort_order), '{}'::text[])
    from public.ad_placements ap
   where (case when p_mode = 'AUTO' then ap.bookable else ap.code = any (coalesce(p_placements, '{}'::text[])) end)
     and p_format = any (ap.formats)
     and (p_ignore_flags or public.ads_placement_flag(ap.code));
$$;

-- Spend already booked against a campaign for one UTC day (metrics are keyed by UTC day).
create or replace function public.ads_campaign_spend_on(p_campaign_id uuid, p_day date)
returns bigint
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select coalesce(sum(m.spend_cents), 0)::bigint
    from public.ad_daily_metrics m
   where m.campaign_id = p_campaign_id and m.day = p_day;
$$;

-- Platform admin OR an Ads reviewer/admin, for a given user (the service-side twin of
-- ads_is_staff(), which reads auth.uid() and therefore cannot be used from a service call).
create or replace function public.ads_user_is_staff(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select p_user_id is not null and exists (
    select 1 from public.user_roles ur
     where ur.user_id = p_user_id
       and (ur.role = 'admin' or ur.ads_role in ('reviewer', 'admin')));
$$;

revoke all on function public.ads_placement_flag(text) from public, anon, authenticated;
revoke all on function public.ads_unit_placements(text, text[], text, boolean) from public, anon, authenticated;
revoke all on function public.ads_campaign_spend_on(uuid, date) from public, anon, authenticated;
revoke all on function public.ads_user_is_staff(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 4. Inventory — one payload for every surface
-- ---------------------------------------------------------------------------------------

-- The units, as JSON. `p_preview`: staff preview — every placement regardless of its flag,
-- campaigns still in review or approved-but-not-started included, budget not required. Preview
-- events are never billable (see ads_ingest_events_v2).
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

-- The serving rules every client reads (the `delivery.*` settings), and the context vocabulary
-- the client needs to treat high-risk and Panfilo-eligible contexts correctly.
create or replace function public.ads_inventory_config()
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select jsonb_build_object(
    'feed_spacing_min', public.ads_setting_int('delivery.feed_spacing_min', 8),
    'feed_spacing_max', public.ads_setting_int('delivery.feed_spacing_max', 12),
    'shorts_spacing_min', public.ads_setting_int('delivery.shorts_spacing_min', 6),
    'shorts_spacing_max', public.ads_setting_int('delivery.shorts_spacing_max', 10),
    'stories_after_groups', public.ads_setting_int('delivery.stories_after_groups', 4),
    'max_ads_per_session', public.ads_setting_int('delivery.max_ads_per_session', 12),
    'max_ads_per_day', public.ads_setting_int('delivery.max_ads_per_day', 40),
    'new_user_grace_days', public.ads_setting_int('delivery.new_user_grace_days', 3),
    'contexts', coalesce((select jsonb_agg(jsonb_build_object('code', cc.code, 'high_risk', cc.high_risk, 'panfilo', cc.panfilo_eligible) order by cc.code)
                            from public.ad_context_categories cc where cc.active), '[]'::jsonb)
  );
$$;

revoke all on function public.ads_inventory_config() from public, anon, authenticated;

-- Public: identical for every viewer (that is what lets it sit in Redis and the edge cache).
-- Reached only through the Worker with the service key.
create or replace function public.public_ad_inventory()
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select jsonb_build_object(
    'version', 2,
    'generated_at', now(),
    'preview', false,
    'config', public.ads_inventory_config(),
    'units', public.ads_inventory_units(false));
$$;

revoke all on function public.public_ad_inventory() from public, anon, authenticated;
grant execute on function public.public_ad_inventory() to service_role;

-- Staff only, never cached: the same payload with every placement and the ads still in review,
-- so a placement can be seen working in production before its flag is switched on.
create or replace function public.ads_inventory_preview(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  if not public.ads_user_is_staff(p_user_id) then
    raise exception 'ads: staff permission required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'version', 2,
    'generated_at', now(),
    'preview', true,
    'config', public.ads_inventory_config(),
    'units', public.ads_inventory_units(true));
end;
$$;

revoke all on function public.ads_inventory_preview(uuid) from public, anon, authenticated;
grant execute on function public.ads_inventory_preview(uuid) to service_role;

-- ---------------------------------------------------------------------------------------
-- 5. Ingestion v2
-- ---------------------------------------------------------------------------------------

-- Called by the Worker with the service key, AFTER it has authenticated the viewer. Two arguments
-- the browser cannot forge: `p_user_id` (from the verified token) and `p_viewer_country` (from
-- Cloudflare's own `request.cf.country`). Every event is written; `billable` is the judgement, and
-- `reject_reason` says why an event was not billed.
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

-- v1 trusted the browser's word for everything and billed taps as clicks. Nothing may call it now.
revoke all on function public.ads_ingest_events(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 6. Rollup and billing v2
-- ---------------------------------------------------------------------------------------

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
                              and e.reject_reason not in ('frequency_cap', 'user_daily_cap', 'daily_budget_reached', 'budget_exhausted')) as invalid,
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

-- ---------------------------------------------------------------------------------------
-- 7. Ad reports (DSA notice-and-action)
-- ---------------------------------------------------------------------------------------

-- Its own table, staff-only: an advertiser must never be able to learn who reported their ad, and
-- `ad_moderation_cases` is readable by account members.
create table if not exists public.ad_unit_reports (
  id            uuid primary key default gen_random_uuid(),
  ad_unit_id    uuid not null references public.ad_units(id) on delete cascade,
  campaign_id   uuid not null references public.ad_campaigns(id) on delete cascade,
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  reporter_id   uuid references auth.users(id) on delete set null,
  reason        text not null check (reason in ('MISLEADING', 'SCAM', 'INAPPROPRIATE', 'ILLEGAL', 'IRRELEVANT', 'OTHER')),
  details       text check (details is null or char_length(details) <= 500),
  status        text not null default 'OPEN' check (status in ('OPEN', 'DISMISSED', 'AD_REMOVED')),
  resolved_by   uuid references auth.users(id) on delete set null,
  resolved_at   timestamptz,
  created_at    timestamptz not null default now()
);

create index if not exists ad_unit_reports_queue_idx on public.ad_unit_reports (status, created_at);
create index if not exists ad_unit_reports_unit_idx on public.ad_unit_reports (ad_unit_id, status);
-- One open report per person per ad: a second tap updates nothing and counts once.
create unique index if not exists ad_unit_reports_one_open
  on public.ad_unit_reports (ad_unit_id, reporter_id) where status = 'OPEN';

alter table public.ad_unit_reports enable row level security;
revoke all on public.ad_unit_reports from anon, authenticated;
drop policy if exists ad_unit_reports_select_staff on public.ad_unit_reports;
create policy ad_unit_reports_select_staff on public.ad_unit_reports
  for select to authenticated
  using ((select public.ads_is_staff()));

-- Called by the Worker (service key) for the authenticated viewer.
create or replace function public.ads_report_unit(p_user_id uuid, p_unit_id uuid, p_reason text, p_details text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_unit record;
  v_details text := nullif(btrim(coalesce(p_details, '')), '');
begin
  if p_user_id is null then
    raise exception 'ads: sign in required' using errcode = '28000';
  end if;
  if p_reason is null or p_reason not in ('MISLEADING', 'SCAM', 'INAPPROPRIATE', 'ILLEGAL', 'IRRELEVANT', 'OTHER') then
    raise exception 'ads: choose a reason for the report' using errcode = '22023';
  end if;
  if v_details is not null and char_length(v_details) > 500 then
    raise exception 'ads: the report details are too long' using errcode = '22023';
  end if;
  if (select count(*) from public.ad_unit_reports r
       where r.reporter_id = p_user_id and r.created_at > now() - interval '1 day') >= 20 then
    raise exception 'ads: too many reports today; try again tomorrow' using errcode = '54000';
  end if;

  select u.id, s.campaign_id, u.ad_account_id into v_unit
    from public.ad_units u join public.ad_sets s on s.id = u.ad_set_id
   where u.id = p_unit_id;
  if v_unit.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;

  insert into public.ad_unit_reports (ad_unit_id, campaign_id, ad_account_id, reporter_id, reason, details)
  values (v_unit.id, v_unit.campaign_id, v_unit.ad_account_id, p_user_id, p_reason, v_details)
  on conflict (ad_unit_id, reporter_id) where status = 'OPEN' do nothing;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.ads_report_unit(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ads_report_unit(uuid, uuid, text, text) to service_role;

-- Staff decision on every open report of one ad: DISMISS, or REMOVE_AD — the unit stops (PAUSED,
-- which no advertiser action can undo) and its creative is rejected with the staff note, so it
-- cannot be reused in another campaign either.
create or replace function public.ads_admin_resolve_report(p_unit_id uuid, p_action text, p_note text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_unit public.ad_units%rowtype;
  v_campaign uuid;
  v_count integer;
begin
  perform public.ads_admin_require(false);
  if p_action not in ('DISMISS', 'REMOVE_AD') then
    raise exception 'ads: invalid decision' using errcode = '22023';
  end if;
  if p_action = 'REMOVE_AD' and char_length(btrim(coalesce(p_note, ''))) < 5 then
    raise exception 'ads: explain the decision to the advertiser' using errcode = '22023';
  end if;
  if p_note is not null and char_length(p_note) > 2000 then
    raise exception 'ads: note is too long' using errcode = '22023';
  end if;

  select * into v_unit from public.ad_units u where u.id = p_unit_id for update;
  if v_unit.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  select s.campaign_id into v_campaign from public.ad_sets s where s.id = v_unit.ad_set_id;

  update public.ad_unit_reports
     set status = case when p_action = 'REMOVE_AD' then 'AD_REMOVED' else 'DISMISSED' end,
         resolved_by = auth.uid(), resolved_at = now()
   where ad_unit_id = p_unit_id and status = 'OPEN';
  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;

  if p_action = 'REMOVE_AD' then
    update public.ad_units set status = 'PAUSED' where id = p_unit_id;
    update public.ad_creatives set review_status = 'REJECTED', review_note = btrim(p_note), updated_at = now()
     where id = v_unit.creative_id;
  end if;

  perform public.ads_audit(case when p_action = 'REMOVE_AD' then 'moderation.ad_removed' else 'moderation.report_dismissed' end,
    v_unit.ad_account_id, 'ad_unit', p_unit_id, jsonb_build_object('reports', v_count, 'campaign_id', v_campaign), 'staff');
  return jsonb_build_object('ok', true, 'reports', v_count);
end;
$$;

revoke all on function public.ads_admin_resolve_report(uuid, text, text) from public, anon;
grant execute on function public.ads_admin_resolve_report(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------------------
-- 8. Placement mode through save / submit / read
-- ---------------------------------------------------------------------------------------

create or replace function public.ads_save_campaign(p_account_id uuid, p_campaign_id uuid, p_expected_version integer, p_draft jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_tier text;
  v_campaign public.ad_campaigns%rowtype;
  v_set jsonb := coalesce(p_draft -> 'ad_set', '{}'::jsonb);
  v_name text := btrim(coalesce(p_draft ->> 'name', ''));
  v_objective text := nullif(p_draft ->> 'objective', '');
  v_budget_type text := nullif(p_draft ->> 'budget_type', '');
  v_budget bigint;
  v_start timestamptz;
  v_end timestamptz;
  v_placements text[];
  v_mode text := upper(coalesce(nullif(v_set ->> 'placement_mode', ''), 'MANUAL'));
  v_billing text := coalesce(nullif(v_set ->> 'billing_event', ''), 'CPM');
  v_bid bigint;
  v_freq integer;
  v_targeting jsonb;
  v_creatives uuid[];
  v_set_id uuid;
  v_created boolean := false;
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  select a.tier into v_tier from public.ad_accounts a where a.id = p_account_id;

  if jsonb_typeof(p_draft) is distinct from 'object' or octet_length(p_draft::text) > 32768 then
    raise exception 'ads: invalid campaign draft' using errcode = '22023';
  end if;
  if v_name = '' then v_name := 'Untitled campaign'; end if;
  if char_length(v_name) > 120 then
    raise exception 'ads: campaign name is too long' using errcode = '22023';
  end if;
  if v_objective is not null and v_objective not in ('REACH', 'TRAFFIC', 'PROFILE_VISITS', 'POST_ENGAGEMENT', 'MESSAGES', 'LEADS', 'VIDEO_VIEWS') then
    raise exception 'ads: invalid objective' using errcode = '22023';
  end if;
  if not public.ads_objective_allowed(v_tier, v_objective) then
    raise exception 'ads: this objective needs a verified business advertiser account' using errcode = '42501';
  end if;
  if v_budget_type is not null and v_budget_type not in ('LIFETIME', 'DAILY') then
    raise exception 'ads: invalid budget type' using errcode = '22023';
  end if;
  if v_mode not in ('AUTO', 'MANUAL') then
    raise exception 'ads: invalid placement mode' using errcode = '22023';
  end if;

  begin
    v_budget := nullif(p_draft ->> 'budget_cents', '')::bigint;
    v_start := nullif(p_draft ->> 'start_at', '')::timestamptz;
    v_end := nullif(p_draft ->> 'end_at', '')::timestamptz;
    v_bid := nullif(v_set ->> 'bid_cents', '')::bigint;
    v_freq := coalesce(nullif(v_set ->> 'frequency_cap_per_day', '')::integer, 3);
  exception when others then
    raise exception 'ads: invalid number or date in campaign draft' using errcode = '22023';
  end;
  if v_budget is not null and (v_budget < 0 or v_budget > 100000000) then
    raise exception 'ads: budget out of range' using errcode = '22023';
  end if;
  if v_start is not null and v_end is not null and v_end <= v_start then
    raise exception 'ads: the end date must be after the start date' using errcode = '22023';
  end if;
  if v_billing not in ('CPM', 'CPC') then
    raise exception 'ads: invalid billing event' using errcode = '22023';
  end if;
  if v_bid is not null and (v_bid < 1 or v_bid > 100000) then
    raise exception 'ads: bid out of range' using errcode = '22023';
  end if;
  if v_freq < 1 or v_freq > 10 then
    raise exception 'ads: frequency cap must be between 1 and 10 per day' using errcode = '22023';
  end if;

  -- AUTO keeps no list of its own: it follows whatever is open for booking when it is served.
  if v_mode = 'AUTO' then
    v_placements := '{}';
  elsif jsonb_typeof(v_set -> 'placements') = 'array' then
    select coalesce(array_agg(distinct x), '{}') into v_placements from jsonb_array_elements_text(v_set -> 'placements') x;
  else
    v_placements := '{}';
  end if;
  if exists (select 1 from unnest(v_placements) p
             where not exists (select 1 from public.ad_placements ap where ap.code = p and ap.bookable)) then
    raise exception 'ads: one of the selected placements is not available' using errcode = '22023';
  end if;

  v_targeting := public.ads_normalize_targeting(v_set -> 'targeting');

  if jsonb_typeof(p_draft -> 'creative_ids') = 'array' then
    if jsonb_array_length(p_draft -> 'creative_ids') > 5 then
      raise exception 'ads: up to 5 ads per campaign' using errcode = '22023';
    end if;
    begin
      select coalesce(array_agg(distinct x::uuid), '{}') into v_creatives from jsonb_array_elements_text(p_draft -> 'creative_ids') x;
    exception when others then
      raise exception 'ads: invalid creative id' using errcode = '22023';
    end;
    if exists (select 1 from unnest(v_creatives) c
               where not exists (select 1 from public.ad_creatives cr where cr.id = c and cr.ad_account_id = p_account_id)) then
      raise exception 'ads: not found' using errcode = 'P0002';
    end if;
  else
    v_creatives := '{}';
  end if;

  if p_campaign_id is null then
    if (select count(*) from public.ad_campaigns c where c.ad_account_id = p_account_id and c.status = 'DRAFT') >= 200 then
      raise exception 'ads: too many draft campaigns' using errcode = '54000';
    end if;
    insert into public.ad_campaigns (ad_account_id, name, objective, budget_type, budget_cents, start_at, end_at, created_by)
    values (p_account_id, v_name, v_objective, v_budget_type, v_budget, v_start, v_end, auth.uid())
    returning * into v_campaign;
    v_created := true;
  else
    select * into v_campaign from public.ad_campaigns c
    where c.id = p_campaign_id and c.ad_account_id = p_account_id for update;
    if v_campaign.id is null then
      raise exception 'ads: not found' using errcode = 'P0002';
    end if;
    if v_campaign.status not in ('DRAFT', 'PENDING_PAYMENT', 'REJECTED') then
      raise exception 'ads: a submitted campaign cannot be edited; withdraw it or duplicate it' using errcode = '22023';
    end if;
    if p_expected_version is not null and p_expected_version <> v_campaign.version then
      raise exception 'ads: this campaign was changed in another window; reload to continue' using errcode = '40001';
    end if;
    update public.ad_campaigns
       set name = v_name, objective = v_objective, budget_type = v_budget_type, budget_cents = v_budget,
           start_at = v_start, end_at = v_end, status = 'DRAFT', review_note = case when status = 'REJECTED' then review_note else null end,
           version = version + 1, updated_at = now()
     where id = v_campaign.id
    returning * into v_campaign;
  end if;

  select s.id into v_set_id from public.ad_sets s where s.campaign_id = v_campaign.id order by s.created_at limit 1;
  if v_set_id is null then
    insert into public.ad_sets (campaign_id, ad_account_id, placements, placement_mode, billing_event, bid_cents, frequency_cap_per_day, targeting)
    values (v_campaign.id, p_account_id, v_placements, v_mode, v_billing, v_bid, v_freq, v_targeting)
    returning id into v_set_id;
  else
    update public.ad_sets
       set placements = v_placements, placement_mode = v_mode, billing_event = v_billing, bid_cents = v_bid,
           frequency_cap_per_day = v_freq, targeting = v_targeting, updated_at = now()
     where id = v_set_id;
  end if;

  delete from public.ad_units u where u.ad_set_id = v_set_id and not (u.creative_id = any (v_creatives));
  insert into public.ad_units (ad_set_id, ad_account_id, creative_id)
  select v_set_id, p_account_id, c from unnest(v_creatives) c
  on conflict (ad_set_id, creative_id) do nothing;

  if v_created then
    perform public.ads_audit('campaign.created', p_account_id, 'ad_campaign', v_campaign.id, '{}'::jsonb);
  end if;

  return jsonb_build_object('id', v_campaign.id, 'version', v_campaign.version, 'status', v_campaign.status);
end;
$function$;

create or replace function public.ads_submit_campaign(p_account_id uuid, p_campaign_id uuid, p_expected_version integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_account public.ad_accounts%rowtype;
  v_c public.ad_campaigns%rowtype;
  v_set public.ad_sets%rowtype;
  v_effective text[];
  v_total bigint;
  v_days bigint;
  v_needed bigint;
  v_reserved bigint;
  v_available bigint;
  v_text text;
  v_flags jsonb;
  v_live integer;
  v_cap integer;
  v_high_risk boolean;
  v_floor bigint;
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  select * into v_account from public.ad_accounts a where a.id = p_account_id;
  if v_account.verification_level in ('RESTRICTED', 'SUSPENDED') then
    raise exception 'ads: this advertiser account cannot submit campaigns right now' using errcode = '42501';
  end if;

  select * into v_c from public.ad_campaigns c where c.id = p_campaign_id and c.ad_account_id = p_account_id for update;
  if v_c.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if v_c.status not in ('DRAFT', 'PENDING_PAYMENT') then
    raise exception 'ads: this campaign has already been submitted' using errcode = '22023';
  end if;
  if p_expected_version is not null and p_expected_version <> v_c.version then
    raise exception 'ads: this campaign was changed in another window; reload to continue' using errcode = '40001';
  end if;

  -- Completeness
  if v_c.objective is null or v_c.budget_type is null or coalesce(v_c.budget_cents, 0) <= 0
     or v_c.start_at is null or v_c.end_at is null then
    raise exception 'ads: choose an objective, budget and schedule before submitting' using errcode = '22023';
  end if;
  if not public.ads_objective_allowed(v_account.tier, v_c.objective) then
    raise exception 'ads: this objective needs a verified business advertiser account' using errcode = '42501';
  end if;
  if v_c.start_at < now() - interval '1 hour' then
    raise exception 'ads: the start date is in the past' using errcode = '22023';
  end if;
  if v_c.end_at > v_c.start_at + interval '365 days' then
    raise exception 'ads: campaigns can run for at most 365 days' using errcode = '22023';
  end if;

  select * into v_set from public.ad_sets s where s.campaign_id = v_c.id order by s.created_at limit 1;
  if v_set.id is null then
    raise exception 'ads: choose at least one placement' using errcode = '22023';
  end if;
  -- The placements this ad set will actually be considered for: its own list, or (AUTO) every
  -- placement open for booking.
  if v_set.placement_mode = 'AUTO' then
    select coalesce(array_agg(ap.code), '{}') into v_effective from public.ad_placements ap where ap.bookable;
  else
    v_effective := coalesce(v_set.placements, '{}');
  end if;
  if cardinality(v_effective) = 0 then
    raise exception 'ads: choose at least one placement' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_effective) p
             where not exists (select 1 from public.ad_placements ap where ap.code = p and ap.bookable)) then
    raise exception 'ads: one of the selected placements is no longer available' using errcode = '22023';
  end if;
  v_floor := case v_set.billing_event
               when 'CPC' then public.ads_setting_int('billing.cpc_floor_cents', 10)
               else public.ads_setting_int('billing.cpm_floor_cents', 150) end;
  if v_set.bid_cents is null or v_set.bid_cents < v_floor then
    raise exception 'ads: the maximum bid is below the minimum of % cents', v_floor using errcode = '22023';
  end if;
  if not exists (select 1 from public.ad_units u where u.ad_set_id = v_set.id) then
    raise exception 'ads: add at least one ad' using errcode = '22023';
  end if;
  if exists (select 1 from public.ad_units u join public.ad_creatives cr on cr.id = u.creative_id
             where u.ad_set_id = v_set.id and cr.review_status = 'REJECTED') then
    raise exception 'ads: remove rejected ads before submitting' using errcode = '22023';
  end if;
  -- Every ad must be showable somewhere among the placements…
  if exists (select 1 from public.ad_units u join public.ad_creatives cr on cr.id = u.creative_id
             where u.ad_set_id = v_set.id
               and not exists (select 1 from unnest(v_effective) p join public.ad_placements ap on ap.code = p
                               where cr.format = any (ap.formats))) then
    raise exception 'ads: an ad format does not fit one of the selected placements' using errcode = '22023';
  end if;
  -- …and every placement the advertiser picked by hand must have an ad it can show. (AUTO simply
  -- skips the placements none of its ads fit, the way automatic placements do.)
  if v_set.placement_mode = 'MANUAL' and exists (
       select 1 from unnest(v_effective) p join public.ad_placements ap on ap.code = p
        where not exists (select 1 from public.ad_units u join public.ad_creatives cr on cr.id = u.creative_id
                           where u.ad_set_id = v_set.id and cr.format = any (ap.formats))) then
    raise exception 'ads: one of the selected placements has no ad in a format it can show' using errcode = '22023';
  end if;

  v_total := public.ads_campaign_total_cents(v_c.budget_type, v_c.budget_cents, v_c.start_at, v_c.end_at);
  v_days := greatest(1, ceil(extract(epoch from (v_c.end_at - v_c.start_at)) / 86400.0)::bigint);
  if v_total is null or v_total <= 0 then
    raise exception 'ads: invalid budget' using errcode = '22023';
  end if;
  if v_total / v_days < public.ads_setting_int('billing.min_daily_budget_cents', 500) then
    raise exception 'ads: the budget is below the daily minimum' using errcode = '22023';
  end if;
  if v_total > 100000000 then
    raise exception 'ads: the total budget is too large' using errcode = '22023';
  end if;

  v_cap := case v_account.tier when 'enterprise' then 500 when 'business' then 50 else 3 end;
  select count(*) into v_live from public.ad_campaigns c
  where c.ad_account_id = p_account_id and c.status in ('PENDING_REVIEW', 'APPROVED', 'ACTIVE', 'PAUSED', 'LIMITED');
  if v_live >= v_cap then
    raise exception 'ads: this account has reached its limit of % running campaigns', v_cap using errcode = '54000';
  end if;

  -- Policy screen across everything the audience will read.
  select concat_ws(' ', v_c.name, string_agg(concat_ws(' ', cr.headline, cr.primary_text, cr.name), ' '))
    into v_text
  from public.ad_units u join public.ad_creatives cr on cr.id = u.creative_id
  where u.ad_set_id = v_set.id;
  v_flags := public.ads_policy_screen(v_text);
  if exists (select 1 from public.ad_units u join public.ad_creatives cr on cr.id = u.creative_id
             where u.ad_set_id = v_set.id and public.ads_domain_blocked(cr.destination_host)) then
    v_flags := jsonb_set(v_flags, '{blocked}', (v_flags -> 'blocked') || '["BLOCKED_DESTINATION"]'::jsonb);
  end if;
  if jsonb_array_length(v_flags -> 'blocked') > 0 then
    perform public.ads_audit('campaign.blocked', p_account_id, 'ad_campaign', v_c.id, jsonb_build_object('flags', v_flags));
    raise exception 'ads: this campaign breaks HIMMIH advertising policy (%)',
      (select string_agg(x, ', ') from jsonb_array_elements_text(v_flags -> 'blocked') x) using errcode = '22023';
  end if;

  v_high_risk := public.ads_type_is_high_risk(v_account.advertiser_type)
    or exists (select 1 from jsonb_array_elements_text(coalesce(v_set.targeting -> 'contexts', '[]'::jsonb)) x
               join public.ad_context_categories cc on cc.code = x where cc.high_risk);

  -- Money: reserve the full planned total. The budget row is created on first submit.
  insert into public.ad_campaign_budgets (campaign_id, ad_account_id, currency, total_budget_cents)
  values (v_c.id, p_account_id, v_c.currency, v_total)
  on conflict (campaign_id) do update set total_budget_cents = excluded.total_budget_cents, updated_at = now();

  select b.reserved_cents into v_reserved from public.ad_campaign_budgets b where b.campaign_id = v_c.id;
  v_needed := v_total - coalesce(v_reserved, 0);

  insert into public.ad_ledger_accounts (ad_account_id, currency) values (p_account_id, v_account.currency)
  on conflict (ad_account_id) do nothing;
  select l.available_cents into v_available from public.ad_ledger_accounts l where l.ad_account_id = p_account_id for update;

  if v_needed > 0 and v_available < v_needed then
    update public.ad_campaigns set status = 'PENDING_PAYMENT', policy_flags = v_flags, updated_at = now(), version = version + 1
    where id = v_c.id;
    perform public.ads_audit('campaign.pending_payment', p_account_id, 'ad_campaign', v_c.id,
      jsonb_build_object('total_cents', v_total, 'shortfall_cents', v_needed - v_available));
    return jsonb_build_object('status', 'PENDING_PAYMENT', 'total_cents', v_total,
      'shortfall_cents', v_needed - greatest(v_available, 0));
  end if;

  if v_needed > 0 then
    perform public.ads_ledger_post(p_account_id, v_c.id, 'RESERVE', v_needed,
      'reserve:submit:' || v_c.id::text || ':' || v_c.version::text, null, 'Campaign submitted');
  elsif v_needed < 0 then
    perform public.ads_ledger_post(p_account_id, v_c.id, 'RELEASE', -v_needed,
      'release:submit:' || v_c.id::text || ':' || v_c.version::text, null, 'Budget lowered before review');
  end if;

  update public.ad_campaigns
     set status = 'PENDING_REVIEW', policy_flags = v_flags, submitted_at = now(), review_note = null,
         updated_at = now(), version = version + 1
   where id = v_c.id;

  update public.ad_creatives cr set review_status = 'PENDING'
  from public.ad_units u where u.ad_set_id = v_set.id and u.creative_id = cr.id and cr.review_status <> 'APPROVED';

  insert into public.ad_moderation_cases (kind, ad_account_id, campaign_id, policy_flags, requires_senior)
  values ('CAMPAIGN_REVIEW', p_account_id, v_c.id, v_flags,
          jsonb_array_length(v_flags -> 'review') > 0 or v_high_risk)
  on conflict (campaign_id) where status = 'OPEN' and kind = 'CAMPAIGN_REVIEW' do nothing;

  perform public.ads_audit('campaign.submitted', p_account_id, 'ad_campaign', v_c.id,
    jsonb_build_object('total_cents', v_total, 'reserved_cents', greatest(v_needed, 0), 'flags', v_flags));

  return jsonb_build_object('status', 'PENDING_REVIEW', 'total_cents', v_total, 'shortfall_cents', 0);
end;
$function$;

create or replace function public.ads_get_campaign(p_account_id uuid, p_campaign_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_c public.ad_campaigns%rowtype;
  v_set public.ad_sets%rowtype;
begin
  perform public.ads_require(p_account_id, 'campaigns.read');
  select * into v_c from public.ad_campaigns c where c.id = p_campaign_id and c.ad_account_id = p_account_id;
  if v_c.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  select * into v_set from public.ad_sets s where s.campaign_id = v_c.id order by s.created_at limit 1;
  return jsonb_build_object(
    'campaign', jsonb_build_object(
      'id', v_c.id, 'name', v_c.name, 'objective', v_c.objective, 'status', v_c.status,
      'budget_type', v_c.budget_type, 'budget_cents', v_c.budget_cents, 'currency', v_c.currency,
      'start_at', v_c.start_at, 'end_at', v_c.end_at, 'review_note', v_c.review_note,
      'policy_review', v_c.policy_flags -> 'review', 'version', v_c.version, 'source', v_c.source,
      'submitted_at', v_c.submitted_at, 'approved_at', v_c.approved_at, 'updated_at', v_c.updated_at
    ),
    'ad_set', case when v_set.id is null then null else jsonb_build_object(
      'id', v_set.id, 'placements', v_set.placements, 'placement_mode', v_set.placement_mode,
      'billing_event', v_set.billing_event,
      'bid_cents', v_set.bid_cents, 'frequency_cap_per_day', v_set.frequency_cap_per_day,
      'targeting', v_set.targeting) end,
    'creative_ids', coalesce((select jsonb_agg(u.creative_id order by u.created_at) from public.ad_units u where u.ad_set_id = v_set.id), '[]'::jsonb),
    'budget', (select jsonb_build_object('total_cents', b.total_budget_cents, 'reserved_cents', b.reserved_cents, 'spent_cents', b.spent_cents)
               from public.ad_campaign_budgets b where b.campaign_id = v_c.id),
    'metrics', (select jsonb_build_object(
                  'impressions', coalesce(sum(m.impressions), 0), 'clicks', coalesce(sum(m.clicks), 0),
                  'conversions', coalesce(sum(m.conversions), 0), 'spend_cents', coalesce(sum(m.spend_cents), 0))
                from public.ad_daily_metrics m where m.campaign_id = v_c.id),
    -- Where this campaign's ads are being shown right now (each placement's own switch).
    'delivering', case when v_set.id is null then '[]'::jsonb else coalesce((
      select jsonb_agg(distinct p)
        from public.ad_units u join public.ad_creatives cr on cr.id = u.creative_id
        cross join unnest(public.ads_unit_placements(v_set.placement_mode, v_set.placements, cr.format, false)) p
       where u.ad_set_id = v_set.id and u.status = 'ACTIVE'), '[]'::jsonb) end
  );
end;
$function$;

create or replace function public.ads_list_ad_sets(p_account_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
begin
  perform public.ads_require(p_account_id, 'campaigns.read');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.name, 'placements', s.placements, 'placement_mode', s.placement_mode,
      'billing_event', s.billing_event,
      'bid_cents', s.bid_cents, 'frequency_cap_per_day', s.frequency_cap_per_day, 'targeting', s.targeting,
      'updated_at', s.updated_at,
      'campaign', jsonb_build_object('id', c.id, 'name', c.name, 'status', c.status, 'objective', c.objective,
                                     'start_at', c.start_at, 'end_at', c.end_at, 'currency', c.currency),
      'ad_count', (select count(*) from public.ad_units u where u.ad_set_id = s.id)
    ) order by s.updated_at desc)
    from public.ad_sets s join public.ad_campaigns c on c.id = s.campaign_id
    where s.ad_account_id = p_account_id
  ), '[]'::jsonb);
end;
$function$;

-- The staff queue gains the ad reports, grouped per ad (and the placement mode on reviews).
create or replace function public.ads_admin_queue()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public'
as $function$
begin
  perform public.ads_admin_require(false);
  return jsonb_build_object(
    'campaigns', coalesce((
      select jsonb_agg(jsonb_build_object(
        'case_id', k.id, 'requires_senior', k.requires_senior, 'flags', k.policy_flags, 'opened_at', k.created_at,
        'campaign', jsonb_build_object('id', c.id, 'name', c.name, 'objective', c.objective, 'budget_type', c.budget_type,
                                       'budget_cents', c.budget_cents, 'start_at', c.start_at, 'end_at', c.end_at),
        'account', jsonb_build_object('id', a.id, 'name', a.name, 'advertiser_type', a.advertiser_type,
                                      'verification_level', a.verification_level, 'tier', a.tier,
                                      'high_risk', public.ads_type_is_high_risk(a.advertiser_type)),
        'ad_set', (select jsonb_build_object('placements', s.placements, 'placement_mode', s.placement_mode,
                                             'targeting', s.targeting,
                                             'billing_event', s.billing_event, 'bid_cents', s.bid_cents)
                   from public.ad_sets s where s.campaign_id = c.id order by s.created_at limit 1),
        'creatives', coalesce((
          select jsonb_agg(jsonb_build_object('id', cr.id, 'headline', cr.headline, 'primary_text', cr.primary_text,
                                              'cta', cr.cta, 'destination_url', cr.destination_url,
                                              'destination_host', cr.destination_host, 'media_key', m.media_key,
                                              'format', cr.format, 'flags', cr.policy_flags))
          from public.ad_sets s join public.ad_units u on u.ad_set_id = s.id
          join public.ad_creatives cr on cr.id = u.creative_id
          left join public.ad_media_assets m on m.id = cr.media_asset_id
          where s.campaign_id = c.id), '[]'::jsonb)
      ) order by k.created_at)
      from public.ad_moderation_cases k
      join public.ad_campaigns c on c.id = k.campaign_id
      join public.ad_accounts a on a.id = k.ad_account_id
      where k.status = 'OPEN' and k.kind = 'CAMPAIGN_REVIEW'
    ), '[]'::jsonb),
    'verifications', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'requested_level', v.requested_level, 'legal_name', v.legal_name,
        'registration_number', v.registration_number, 'website_url', v.website_url, 'country_code', v.country_code,
        'created_at', v.created_at,
        'account', jsonb_build_object('id', a.id, 'name', a.name, 'advertiser_type', a.advertiser_type,
                                      'verification_level', a.verification_level, 'tier', a.tier)
      ) order by v.created_at)
      from public.ad_advertiser_verifications v join public.ad_accounts a on a.id = v.ad_account_id
      where v.status = 'PENDING'
    ), '[]'::jsonb),
    'billing_cases', coalesce((
      select jsonb_agg(jsonb_build_object('id', k.id, 'note', k.note, 'created_at', k.created_at,
                                          'account', jsonb_build_object('id', a.id, 'name', a.name)) order by k.created_at)
      from public.ad_moderation_cases k join public.ad_accounts a on a.id = k.ad_account_id
      where k.status = 'OPEN' and k.kind = 'BILLING_REVIEW'
    ), '[]'::jsonb),
    -- Reporter identities stay out of this payload too: staff decide on the ad, not on who flagged it.
    'ad_reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'unit_id', g.ad_unit_id,
        'reports', g.n,
        'reasons', g.reasons,
        'details', g.details,
        'first_at', g.first_at,
        'campaign', jsonb_build_object('id', c.id, 'name', c.name, 'status', c.status),
        'account', jsonb_build_object('id', a.id, 'name', a.name, 'verification_level', a.verification_level),
        'creative', jsonb_build_object('id', cr.id, 'headline', cr.headline, 'primary_text', cr.primary_text, 'cta', cr.cta,
                                       'destination_url', cr.destination_url, 'destination_host', cr.destination_host,
                                       'media_key', m.media_key, 'format', cr.format)
      ) order by g.n desc, g.first_at)
      from (
        select r.ad_unit_id, count(*) as n, min(r.created_at) as first_at,
               (select jsonb_agg(distinct r2.reason) from public.ad_unit_reports r2
                 where r2.ad_unit_id = r.ad_unit_id and r2.status = 'OPEN') as reasons,
               (select jsonb_agg(d.details order by d.created_at desc) from (
                  select r3.details, r3.created_at from public.ad_unit_reports r3
                   where r3.ad_unit_id = r.ad_unit_id and r3.status = 'OPEN' and r3.details is not null
                   order by r3.created_at desc limit 5) d) as details
          from public.ad_unit_reports r
         where r.status = 'OPEN'
         group by r.ad_unit_id
      ) g
      join public.ad_units u on u.id = g.ad_unit_id
      join public.ad_sets s on s.id = u.ad_set_id
      join public.ad_campaigns c on c.id = s.campaign_id
      join public.ad_accounts a on a.id = c.ad_account_id
      join public.ad_creatives cr on cr.id = u.creative_id
      left join public.ad_media_assets m on m.id = cr.media_asset_id
    ), '[]'::jsonb)
  );
end;
$function$;
