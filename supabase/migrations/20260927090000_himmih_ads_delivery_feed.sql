-- HIMMIH Ads — delivery, phase 1: the FEED placement.
--
-- Until now the Ads Manager could sell a campaign but nothing could deliver it: the feed's
-- sponsored card was served from the legacy `public.advertisements` table, which has no
-- budget, no ledger and no moderation. This migration makes a real HIMMIH campaign the
-- thing the feed serves, counts what it delivers, and charges it.
--
-- THE CONSTRAINT THAT SHAPES ALL OF THIS: `/api/public/ads` is held in Redis and at the
-- Cloudflare edge as ONE copy for every visitor (worker/cache/publicSurface.ts), so the
-- selection below cannot know who is asking. Targeting is therefore emitted with the row
-- and evaluated on the client, and impressions are reported back by the client through a
-- separate authenticated route. That is a deliberate trade: it keeps a burst of Home loads
-- off this database, which a Micro instance has already been taken down by once.

-- ---------------------------------------------------------------------------------------
-- 1. Delivery events
-- ---------------------------------------------------------------------------------------

-- One row per reported impression/click. Rows are kept even when they are NOT billable:
-- a rejected event is the evidence behind `ad_daily_metrics.invalid_events`, and throwing
-- it away would make an advertiser dispute unanswerable.
create table if not exists public.ad_delivery_events (
  id              bigint generated always as identity primary key,
  ad_unit_id      uuid not null references public.ad_units(id) on delete cascade,
  campaign_id     uuid not null references public.ad_campaigns(id) on delete cascade,
  ad_account_id   uuid not null references public.ad_accounts(id) on delete cascade,
  user_id         uuid references auth.users(id) on delete set null,
  event_type      text not null check (event_type in ('IMPRESSION', 'VIEWABLE', 'CLICK')),
  placement       text not null default 'FEED',
  -- Deterministic on the client (unit:user:type:slot:hour) so a retry, a re-render or a
  -- second beacon for the same exposure collapses into one row instead of a second charge.
  idempotency_key text not null,
  billable        boolean not null default false,
  reject_reason   text,
  rolled_up_at    timestamptz,
  created_at      timestamptz not null default now(),
  constraint ad_delivery_events_key_unique unique (idempotency_key)
);

-- The rollup's own scan: unbilled, billable, oldest first.
create index if not exists ad_delivery_events_rollup_idx
  on public.ad_delivery_events (campaign_id, created_at)
  where billable and rolled_up_at is null;

-- The frequency-cap lookup, which runs per event on ingestion and so has to be cheap.
create index if not exists ad_delivery_events_cap_idx
  on public.ad_delivery_events (user_id, ad_unit_id, created_at)
  where billable;

create index if not exists ad_delivery_events_created_idx
  on public.ad_delivery_events (created_at);

alter table public.ad_delivery_events enable row level security;

-- This project grants ALL on new public tables to anon AND authenticated by default
-- (ALTER DEFAULT PRIVILEGES), so a GRANT here would restrict nothing — the REVOKE is what
-- actually closes the table. Everything goes through the SECURITY DEFINER RPC below.
revoke all on public.ad_delivery_events from anon, authenticated;

-- Staff can read the raw events; nobody writes directly.
drop policy if exists ad_delivery_events_select_staff on public.ad_delivery_events;
create policy ad_delivery_events_select_staff on public.ad_delivery_events
  for select to authenticated
  using ((select public.ads_is_staff()));

-- ---------------------------------------------------------------------------------------
-- 2. Selection — `public_feed_ads()` now reads HIMMIH campaigns
-- ---------------------------------------------------------------------------------------

-- The return shape is UNCHANGED except for one added column, so the client contract
-- (src/lib/feedAds.ts, src/lib/adsRelevance.ts) and both cache layers keep working:
-- `target_countries` is additive, and the Worker's validator only requires `id`.
--
-- `target_countries` exists because HIMMIH targeting carries a LIST of countries
-- (ad_sets.targeting -> current_countries, up to 50) and the legacy single
-- `target_country` cannot express it. Collapsing a list to NULL would deliver — and bill —
-- a campaign outside the geography its buyer paid for, so the list is sent instead.
drop function if exists public.public_feed_ads();
create or replace function public.public_feed_ads()
returns table (
  id uuid,
  type text,
  title text,
  content text,
  image_url text,
  link_url text,
  code_ref text,
  cta_label text,
  target_continent text,
  target_country text,
  target_countries text[],
  created_at timestamptz
)
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select
    u.id,                                    -- the AD UNIT is the attribution key
    lower(cr.format)                as type,
    cr.headline                     as title,
    cr.primary_text                 as content,
    case when ma.media_key is not null then '/media/' || ma.media_key end as image_url,
    cr.destination_url              as link_url,
    null::text                      as code_ref,
    cr.cta                          as cta_label,
    null::text                      as target_continent,
    -- Exactly one targeted country still fills the legacy field, so an older client that
    -- does not know about the list keeps behaving correctly rather than over-delivering.
    case
      when jsonb_array_length(coalesce(s.targeting -> 'current_countries', '[]'::jsonb)) = 1
      then s.targeting -> 'current_countries' ->> 0
    end                             as target_country,
    case
      when s.targeting ? 'current_countries'
      then array(select jsonb_array_elements_text(s.targeting -> 'current_countries'))
    end                             as target_countries,
    u.created_at
  from public.ad_units u
  join public.ad_sets s          on s.id = u.ad_set_id
  join public.ad_campaigns c     on c.id = s.campaign_id
  join public.ad_creatives cr    on cr.id = u.creative_id
  join public.ad_accounts acc    on acc.id = c.ad_account_id
  left join public.ad_media_assets ma on ma.id = cr.media_asset_id
  join public.ad_campaign_budgets b on b.campaign_id = c.id
  where u.status = 'ACTIVE'
    and cr.review_status = 'APPROVED'
    and c.status = 'ACTIVE'
    and c.start_at <= now()
    and coalesce(c.end_at, 'infinity'::timestamptz) > now()
    and 'FEED' = any (s.placements)          -- phase 1 serves this placement only
    and b.reserved_cents > 0                  -- nothing to spend, nothing to serve
    and acc.verification_level not in ('SUSPENDED', 'RESTRICTED')
  order by u.created_at desc
  limit 20;
$$;

revoke all on function public.public_feed_ads() from public, anon, authenticated;
-- Reached only through the Worker's public RPC caller, same as before this migration.
grant execute on function public.public_feed_ads() to service_role;

-- ---------------------------------------------------------------------------------------
-- 3. Ingestion — what the client reports back
-- ---------------------------------------------------------------------------------------

-- Runs as the signed-in viewer. Every event is written; `billable` is the judgement.
-- A caller cannot make an event billable by lying: the campaign state, the placement, the
-- budget and the frequency cap are all re-read here from the database.
create or replace function public.ads_ingest_events(p_events jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_uid       uuid := auth.uid();
  v_event     jsonb;
  v_unit      uuid;
  v_type      text;
  v_key       text;
  v_row       record;
  v_reason    text;
  v_billable  boolean;
  v_seen      integer := 0;
  v_accepted  integer := 0;
  v_rejected  integer := 0;
begin
  if v_uid is null then
    raise exception 'ads: sign in required' using errcode = '28000';
  end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    raise exception 'ads: invalid events' using errcode = '22023';
  end if;
  -- A batch is a page of feed, not a firehose. The Worker rate-limits too.
  if jsonb_array_length(p_events) > 50 then
    raise exception 'ads: too many events' using errcode = '22023';
  end if;

  for v_event in select * from jsonb_array_elements(p_events) loop
    v_seen := v_seen + 1;
    v_reason := null;
    v_billable := false;

    v_unit := nullif(v_event ->> 'unit_id', '')::uuid;
    v_type := upper(coalesce(v_event ->> 'event_type', ''));
    v_key  := left(coalesce(v_event ->> 'idempotency_key', ''), 200);

    if v_unit is null or v_type not in ('IMPRESSION', 'VIEWABLE', 'CLICK') or v_key = '' then
      v_rejected := v_rejected + 1;
      continue;                                  -- malformed: nothing to attribute it to
    end if;

    select u.id            as unit_id,
           c.id            as campaign_id,
           c.ad_account_id as account_id,
           c.status        as campaign_status,
           c.start_at, c.end_at,
           s.placements, s.billing_event, s.frequency_cap_per_day,
           cr.review_status,
           b.reserved_cents,
           acc.verification_level
      into v_row
      from public.ad_units u
      join public.ad_sets s       on s.id = u.ad_set_id
      join public.ad_campaigns c  on c.id = s.campaign_id
      join public.ad_creatives cr on cr.id = u.creative_id
      join public.ad_accounts acc on acc.id = c.ad_account_id
      join public.ad_campaign_budgets b on b.campaign_id = c.id
     where u.id = v_unit;

    if not found then
      v_rejected := v_rejected + 1;
      continue;                                  -- unknown unit: not ours to record
    end if;

    -- Order matters only for which reason is reported; any one of these blocks billing.
    if v_row.campaign_status <> 'ACTIVE' then
      v_reason := 'campaign_not_active';
    elsif v_row.start_at > now() or coalesce(v_row.end_at, 'infinity'::timestamptz) <= now() then
      v_reason := 'outside_schedule';
    elsif not ('FEED' = any (v_row.placements)) then
      v_reason := 'placement_not_enabled';
    elsif v_row.review_status <> 'APPROVED' then
      v_reason := 'creative_not_approved';
    elsif v_row.verification_level in ('SUSPENDED', 'RESTRICTED') then
      v_reason := 'account_restricted';
    elsif v_row.reserved_cents <= 0 then
      v_reason := 'budget_exhausted';
    elsif v_row.frequency_cap_per_day is not null and v_type = 'VIEWABLE' and (
      select count(*) from public.ad_delivery_events e
       where e.user_id = v_uid and e.ad_unit_id = v_unit
         and e.billable and e.event_type = 'VIEWABLE'
         and e.created_at >= date_trunc('day', now())
    ) >= v_row.frequency_cap_per_day then
      -- Over the cap the ad may still have been on screen; it simply is not charged again.
      v_reason := 'frequency_cap';
    end if;

    -- Only the ad set's own billing event costs money. An IMPRESSION under CPM is kept for
    -- reporting (it is the denominator of the viewability rate) but never charged.
    v_billable := v_reason is null and (
      (v_row.billing_event = 'CPM' and v_type = 'VIEWABLE') or
      (v_row.billing_event = 'CPC' and v_type = 'CLICK')
    );

    insert into public.ad_delivery_events
      (ad_unit_id, campaign_id, ad_account_id, user_id, event_type, placement,
       idempotency_key, billable, reject_reason)
    values
      (v_unit, v_row.campaign_id, v_row.account_id, v_uid, v_type, 'FEED',
       v_key, v_billable, v_reason)
    on conflict (idempotency_key) do nothing;

    if found then
      if v_reason is null then v_accepted := v_accepted + 1; else v_rejected := v_rejected + 1; end if;
    end if;
  end loop;

  return jsonb_build_object('seen', v_seen, 'accepted', v_accepted, 'rejected', v_rejected);
end;
$$;

revoke all on function public.ads_ingest_events(jsonb) from public, anon;
grant execute on function public.ads_ingest_events(jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------
-- 4. Rollup and billing
-- ---------------------------------------------------------------------------------------

-- Charges in batches rather than per event: `ads_record_spend` already caps a charge at the
-- campaign's reserved budget, is idempotent on its batch id, and completes the campaign when
-- the reserve runs out — so this function must not reimplement any of that.
create or replace function public.ads_rollup_delivery()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row       record;
  v_batch     text;
  v_amount    bigint;
  v_campaigns integer := 0;
  v_charged   bigint := 0;
  v_result    jsonb;
begin
  for v_row in
    -- Every unrolled event for the campaign bounds this batch, not just the billable ones —
    -- a rejected event sitting after the last billable one must still be swept, or it lags
    -- until another billable event happens to arrive for the same campaign, which may be never.
    -- `max(uuid)` has no aggregate in Postgres; `ad_account_id` is functionally dependent on
    -- `campaign_id` (one account per campaign), so it groups cleanly instead of aggregating.
    select e.campaign_id,
           e.ad_account_id,
           max(e.id)                                                                    as max_id,
           count(*) filter (where e.billable and e.event_type = 'VIEWABLE')             as viewables,
           count(*) filter (where e.billable and e.event_type = 'CLICK')                as clicks,
           s.billing_event,
           s.bid_cents
      from public.ad_delivery_events e
      join public.ad_units u on u.id = e.ad_unit_id
      join public.ad_sets s  on s.id = u.ad_set_id
     where e.rolled_up_at is null
     group by e.campaign_id, e.ad_account_id, s.billing_event, s.bid_cents
     limit 200
  loop
    v_amount := case
      when v_row.billing_event = 'CPM'
        then ceil(v_row.viewables * v_row.bid_cents / 1000.0)::bigint
      when v_row.billing_event = 'CPC'
        then v_row.clicks * v_row.bid_cents
      else 0
    end;

    -- The highest event id in this batch makes the key deterministic AND unique per set of
    -- events, so a re-run charges nothing while new events still form a new batch.
    v_batch := 'feed:' || v_row.campaign_id::text || ':' || v_row.max_id::text;

    if v_amount > 0 then
      v_result := public.ads_record_spend(v_row.campaign_id, v_amount, v_batch);
      v_charged := v_charged + coalesce((v_result ->> 'charged_cents')::bigint, 0);
    end if;

    insert into public.ad_daily_metrics
      (campaign_id, day, placement, ad_account_id, impressions, viewable_impressions, clicks, spend_cents, invalid_events, updated_at)
    select v_row.campaign_id, date_trunc('day', e.created_at)::date, 'FEED', v_row.ad_account_id,
           count(*) filter (where e.event_type = 'IMPRESSION'),
           count(*) filter (where e.event_type = 'VIEWABLE'),
           count(*) filter (where e.event_type = 'CLICK'),
           -- `invalid_events` is a fraud/rejection signal (see the top-of-file comment), not a
           -- count of "not billed under this ad set". An ordinary IMPRESSION on a CPM set is
           -- never billed and is not invalid; only a row that carries a reject_reason is.
           0, count(*) filter (where e.reject_reason is not null), now()
      from public.ad_delivery_events e
     where e.campaign_id = v_row.campaign_id and e.rolled_up_at is null and e.id <= v_row.max_id
     group by 2
    on conflict (campaign_id, day, placement) do update set
      impressions          = public.ad_daily_metrics.impressions + excluded.impressions,
      viewable_impressions = public.ad_daily_metrics.viewable_impressions + excluded.viewable_impressions,
      clicks               = public.ad_daily_metrics.clicks + excluded.clicks,
      invalid_events       = public.ad_daily_metrics.invalid_events + excluded.invalid_events,
      updated_at           = now();

    update public.ad_daily_metrics m
       set spend_cents = m.spend_cents + v_amount
     where m.campaign_id = v_row.campaign_id and m.placement = 'FEED'
       and m.day = (select max(date_trunc('day', e.created_at)::date)
                      from public.ad_delivery_events e
                     where e.campaign_id = v_row.campaign_id and e.id <= v_row.max_id);

    update public.ad_delivery_events
       set rolled_up_at = now()
     where campaign_id = v_row.campaign_id and rolled_up_at is null and id <= v_row.max_id;

    v_campaigns := v_campaigns + 1;
  end loop;

  -- Same 90-day retention the Shorts view events keep.
  delete from public.ad_delivery_events where created_at < now() - interval '90 days';

  return jsonb_build_object('campaigns', v_campaigns, 'charged_cents', v_charged);
end;
$$;

revoke all on function public.ads_rollup_delivery() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- 5. Run the rollup from the existing cron tick
-- ---------------------------------------------------------------------------------------

-- Re-stated from the live definition (pg_get_functiondef, 2026-09-27) with ONE line added,
-- because the repo's migration files have drifted from what is actually deployed.
create or replace function public.ads_lifecycle_tick()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_row record;
  v_started integer := 0;
  v_completed integer := 0;
begin
  update public.ad_campaigns c set status = 'ACTIVE', updated_at = now(), version = version + 1
  from public.ad_accounts a
  where a.id = c.ad_account_id and c.status = 'APPROVED'
    and c.start_at <= now() and c.end_at > now()
    and a.verification_level not in ('SUSPENDED', 'RESTRICTED');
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
$$;
