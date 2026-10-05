-- HIMMIH Ads — auction signals for delivery (follows 20261003130000).
--
-- Delivery now runs an auction on the client, Facebook-style: every eligible ad is scored by its
-- expected value per impression (the bid; for CPC, the bid times an estimated click rate learned
-- from the campaign's own last 14 days), its relevance to the reader (how many of the advertiser's
-- targeting dimensions the reader matched), a pacing factor that spreads a daily budget across the
-- day, and a quality factor that lowers ads with open reader reports. This migration gives the
-- inventory the three server-side inputs: `stats`, `pacing` and `open_reports`. None of them
-- carries anything about any reader; the payload stays one shared copy for everyone.
--
-- Over the 100-unit cap, the highest bids are kept rather than the newest units.

create or replace function public.ads_inventory_units(p_preview boolean)
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select coalesce(jsonb_agg(q.row_json order by q.bid_cents desc, q.created_at desc), '[]'::jsonb)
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
               -- Auction signals (client: src/lib/ads/delivery.ts). The campaign's own recent record —
               -- viewable impressions and link clicks over the last 14 UTC days — is what an
               -- estimated click rate is learned from; nothing in it is about any reader.
               'stats', jsonb_build_object('impressions', coalesce(st.viewable, 0), 'clicks', coalesce(st.clicks, 0)),
               -- How much of today's DAILY budget is already spent (0..1), so delivery can spread it
               -- over the day instead of burning it in the first hours. Null for lifetime budgets.
               'pacing', case when c.budget_type = 'DAILY' and coalesce(c.budget_cents, 0) > 0
                              then round(least(1, public.ads_campaign_spend_on(c.id, (now() at time zone 'utc')::date)::numeric
                                                  / c.budget_cents), 4) end,
               -- Open reports from readers: a quality signal that lowers an ad's weight while staff
               -- review it. Counts only, never who reported.
               'open_reports', coalesce(rp.n, 0),
               'created_at', u.created_at) as row_json,
             u.created_at,
             s.bid_cents
        from public.ad_units u
        join public.ad_sets s        on s.id = u.ad_set_id
        join public.ad_campaigns c   on c.id = s.campaign_id
        join public.ad_creatives cr  on cr.id = u.creative_id
        join public.ad_accounts acc  on acc.id = c.ad_account_id
        left join public.ad_media_assets ma on ma.id = cr.media_asset_id
        left join public.ad_campaign_budgets b on b.campaign_id = c.id
        left join lateral (
          select sum(dm.viewable_impressions) as viewable, sum(dm.clicks) as clicks
            from public.ad_daily_metrics dm
           where dm.campaign_id = c.id
             and dm.day >= (now() at time zone 'utc')::date - 13
        ) st on true
        left join lateral (
          select count(*) as n from public.ad_unit_reports r where r.ad_unit_id = u.id and r.status = 'OPEN'
        ) rp on true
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
       order by s.bid_cents desc, u.created_at desc
       limit 100
    ) q;
$$;

revoke all on function public.ads_inventory_units(boolean) from public, anon, authenticated;
