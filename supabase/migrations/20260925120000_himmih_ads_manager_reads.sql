-- HIMMIH Ads — read models for the Ads Manager screens (Ad sets, Ads, filtered Reports).
--
-- Read-only and additive: no table, policy, grant or money path changes. Each function follows
-- the same contract as the reads in 20260924120200: one round trip per screen, membership
-- checked by ads_require() before anything is read (non-members get "not found"), fixed sort
-- orders, allowlisted filters, and only the small projections / daily rollups are read.

create or replace function public.ads_list_ad_sets(p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_require(p_account_id, 'campaigns.read');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.name, 'placements', s.placements, 'billing_event', s.billing_event,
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
$$;
revoke all on function public.ads_list_ad_sets(uuid) from public, anon;
grant execute on function public.ads_list_ad_sets(uuid) to authenticated;

create or replace function public.ads_list_ads(p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_require(p_account_id, 'campaigns.read');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', u.id, 'status', u.status, 'created_at', u.created_at,
      'campaign', jsonb_build_object('id', c.id, 'name', c.name, 'status', c.status),
      'ad_set_id', s.id,
      'creative', jsonb_build_object('id', cr.id, 'name', cr.name, 'format', cr.format, 'headline', cr.headline,
                                     'primary_text', cr.primary_text, 'cta', cr.cta, 'destination_host', cr.destination_host,
                                     'review_status', cr.review_status, 'media_key', m.media_key,
                                     'width', m.width, 'height', m.height)
    ) order by u.created_at desc)
    from public.ad_units u
    join public.ad_sets s on s.id = u.ad_set_id
    join public.ad_campaigns c on c.id = s.campaign_id
    join public.ad_creatives cr on cr.id = u.creative_id
    left join public.ad_media_assets m on m.id = cr.media_asset_id
    where u.ad_account_id = p_account_id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.ads_list_ads(uuid) from public, anon;
grant execute on function public.ads_list_ads(uuid) to authenticated;

/**
 * Filtered report: totals, one row per campaign, and a daily series, all from ad_daily_metrics.
 * The campaign filter must belong to the account (else "not found"); the placement filter must be
 * a known placement code. Range is bounded to one year.
 */
create or replace function public.ads_report(
  p_account_id uuid, p_from date, p_to date, p_campaign_id uuid default null, p_placement text default null
)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_require(p_account_id, 'reports.read');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'ads: choose a date range of up to one year' using errcode = '22023';
  end if;
  if p_campaign_id is not null and not exists (
    select 1 from public.ad_campaigns c where c.id = p_campaign_id and c.ad_account_id = p_account_id) then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if p_placement is not null and not exists (select 1 from public.ad_placements p where p.code = p_placement) then
    raise exception 'ads: unknown placement' using errcode = '22023';
  end if;

  return jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'impressions', coalesce(sum(m.impressions), 0), 'viewable_impressions', coalesce(sum(m.viewable_impressions), 0),
        'clicks', coalesce(sum(m.clicks), 0), 'conversions', coalesce(sum(m.conversions), 0),
        'spend_cents', coalesce(sum(m.spend_cents), 0))
      from public.ad_daily_metrics m
      where m.ad_account_id = p_account_id and m.day between p_from and p_to
        and (p_campaign_id is null or m.campaign_id = p_campaign_id)
        and (p_placement is null or m.placement = p_placement)
    ),
    'rows', coalesce((
      select jsonb_agg(row_to_json(r)::jsonb order by r.spend_cents desc, r.name)
      from (
        select c.id, c.name, c.status, c.objective,
               coalesce(sum(m.impressions), 0) impressions, coalesce(sum(m.viewable_impressions), 0) viewable_impressions,
               coalesce(sum(m.clicks), 0) clicks, coalesce(sum(m.conversions), 0) conversions,
               coalesce(sum(m.spend_cents), 0) spend_cents
        from public.ad_campaigns c
        left join public.ad_daily_metrics m on m.campaign_id = c.id and m.day between p_from and p_to
          and (p_placement is null or m.placement = p_placement)
        where c.ad_account_id = p_account_id and c.status <> 'DRAFT'
          and (p_campaign_id is null or c.id = p_campaign_id)
        group by c.id, c.name, c.status, c.objective
      ) r
    ), '[]'::jsonb),
    'series', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', d.day::date, 'impressions', coalesce(x.impressions, 0), 'clicks', coalesce(x.clicks, 0),
        'spend_cents', coalesce(x.spend_cents, 0), 'conversions', coalesce(x.conversions, 0)) order by d.day)
      from generate_series(p_from, p_to, interval '1 day') as d(day)
      left join (
        select m.day, sum(m.impressions) impressions, sum(m.clicks) clicks, sum(m.spend_cents) spend_cents, sum(m.conversions) conversions
        from public.ad_daily_metrics m
        where m.ad_account_id = p_account_id and m.day between p_from and p_to
          and (p_campaign_id is null or m.campaign_id = p_campaign_id)
          and (p_placement is null or m.placement = p_placement)
        group by m.day
      ) x on x.day = d.day::date
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.ads_report(uuid, date, date, uuid, text) from public, anon;
grant execute on function public.ads_report(uuid, date, date, uuid, text) to authenticated;

NOTIFY pgrst, 'reload schema';
