-- NOTIFICATIONS placement (IMAGE) + message inbox target from the linked HIMMIH page.
-- Website destination_url stays on every creative (ads_save_creative unchanged).
-- SEND_MESSAGE opens chat with the page owner; inventory exposes message_user_id + page_id.

insert into public.ad_placements (code, label, formats, bookable, sort_order)
values ('NOTIFICATIONS', 'Notifications', array['IMAGE'], true, 70)
on conflict (code) do update
  set label = excluded.label,
      formats = excluded.formats,
      bookable = excluded.bookable,
      sort_order = excluded.sort_order;

insert into public.ads_settings (key, value, is_public, description) values
  ('ads.notifications', 'true'::jsonb, true,
   'Show sponsored IMAGE cards in the Notifications list (placement NOTIFICATIONS).')
on conflict (key) do nothing;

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
    when 'NOTIFICATIONS' then 'ads.notifications'
    else '' end);
$$;

-- Inventory: page logo + page id + owner (for SEND_MESSAGE → /messages?type=user&id=…).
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
                 'verified', acc.verification_level in ('BASIC_VERIFIED', 'BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED'),
                 'avatar_url', nullif(btrim(coalesce(bp.logo_url, '')), ''),
                 'page_id', bp.id,
                 'message_user_id', bp.owner_id),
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
        left join public.business_profiles bp on bp.id = acc.business_page_id and bp.status = 'active'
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
        left join lateral (
          select count(*) as n from public.ad_unit_reports r
           where r.ad_unit_id = u.id and r.status = 'OPEN' and r.reason <> 'IRRELEVANT'
        ) rp on true
        cross join lateral (
          select case when c.budget_type = 'DAILY' and coalesce(c.budget_cents, 0) > 0
                      then least(1, public.ads_campaign_spend_on(c.id, (now() at time zone 'utc')::date)::numeric
                                    / c.budget_cents) end as pacing,
                 extract(epoch from (now() at time zone 'utc')::time)::numeric / 86400 as day_fraction
        ) pc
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

-- Allow NOTIFICATIONS in event ingestion (same allowlist string everywhere it appears).
do $migrate$
declare
  v_def text;
  v_old text := '''FEED'', ''SHORTS'', ''STORIES'', ''EXPLORE'', ''SEARCH'', ''PANFILO_SPONSORED''';
  v_new text := '''FEED'', ''SHORTS'', ''STORIES'', ''EXPLORE'', ''SEARCH'', ''PANFILO_SPONSORED'', ''NOTIFICATIONS''';
  r record;
begin
  for r in
    select p.oid, pg_get_functiondef(p.oid) as def
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.prosrc like '%' || replace(v_old, '''', '') || '%'
  loop
    v_def := r.def;
    if v_def like '%' || 'NOTIFICATIONS' || '%' then
      continue;
    end if;
    if position(v_old in v_def) = 0 then
      continue;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end
$migrate$;
