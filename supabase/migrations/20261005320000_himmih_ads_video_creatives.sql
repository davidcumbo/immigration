-- HIMMIH Ads — video creatives (follows 20261005290000).
--
-- An advertiser's video is stored only once the Worker has judged its bytes by the platform's
-- delivery profile (probeMp4 + checkDeliveryProfile — H.264/AAC, non-fragmented, fast-start, ≤720p,
-- ≤30 fps, ≤3.5 Mbps — exactly as Shorts and stories) and the ads rules (≤ creative.video_max_seconds,
-- 9:16 to 16:9), with the uploader's metadata taken out. The Manager compresses to that profile
-- before it uploads; the Worker is the control (AGENTS.md "Media Uploads"). This migration is the
-- data side:
--
--   * ad_media_assets takes video/mp4, with its duration and the poster image it opens on (an image
--     of the same account, required for every video, forbidden for an image);
--   * ads_register_video_asset (service_role only) is what the Worker calls; it re-checks the
--     account, the key, the size and length ceilings and the poster;
--   * ads_save_creative derives the creative's format from its file (an MP4 is a VIDEO);
--   * the inventory, the Manager's lists and the review queue carry the video, its poster and
--     its duration. Which placements a VIDEO serves on is already decided by format
--     (ads_unit_placements: ad_placements.formats).
--
-- Every function below is its live definition (pg_get_functiondef) with only the marked spots changed.

alter table public.ad_media_assets add column if not exists duration_ms integer;
alter table public.ad_media_assets add column if not exists poster_asset_id uuid
  references public.ad_media_assets (id) on delete restrict;

alter table public.ad_media_assets drop constraint if exists ad_media_assets_media_type_check;
alter table public.ad_media_assets add constraint ad_media_assets_media_type_check
  check (media_type in ('image/jpeg', 'image/png', 'image/webp', 'video/mp4'));
alter table public.ad_media_assets drop constraint if exists ad_media_assets_media_key_check;
alter table public.ad_media_assets add constraint ad_media_assets_media_key_check
  check (media_key ~ '^ads/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|mp4)$');
alter table public.ad_media_assets drop constraint if exists ad_media_assets_byte_size_check;
alter table public.ad_media_assets add constraint ad_media_assets_byte_size_check
  check (byte_size >= 1 and byte_size <= 31457280);
-- A video always has a duration and a poster; an image never has either.
alter table public.ad_media_assets drop constraint if exists ad_media_assets_video_shape_check;
alter table public.ad_media_assets add constraint ad_media_assets_video_shape_check
  check ((media_type = 'video/mp4' and duration_ms between 1 and 600000 and poster_asset_id is not null)
      or (media_type <> 'video/mp4' and duration_ms is null and poster_asset_id is null));

insert into public.ads_settings (key, value, is_public, description)
values ('creative.video_max_bytes', '31457280'::jsonb, true,
        'Largest advertiser video, in bytes. The Manager compresses to fit; the Worker and the database refuse more.')
on conflict (key) do nothing;

create or replace function public.ads_register_video_asset(
  p_account_id uuid, p_user_id uuid, p_media_key text, p_width integer, p_height integer,
  p_byte_size bigint, p_sha256 text, p_duration_ms integer, p_poster_asset_id uuid
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
  v_max_bytes bigint := coalesce((select (s.value #>> '{}')::bigint from public.ads_settings s where s.key = 'creative.video_max_bytes'), 31457280);
  v_max_ms bigint := coalesce((select (s.value #>> '{}')::bigint from public.ads_settings s where s.key = 'creative.video_max_seconds'), 30) * 1000;
begin
  if not exists (select 1 from public.ad_account_members m
                 where m.ad_account_id = p_account_id and m.user_id = p_user_id
                   and public.ads_role_allows(m.role, 'creatives.write')) then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if p_media_key not like 'ads/' || p_account_id::text || '/%' or p_media_key not like '%.mp4' then
    raise exception 'ads: media key outside the account prefix' using errcode = '42501';
  end if;
  if p_byte_size > v_max_bytes then
    raise exception 'ads: the video is larger than allowed' using errcode = '22023';
  end if;
  if p_duration_ms is null or p_duration_ms < 1 or p_duration_ms > v_max_ms + 500 then
    raise exception 'ads: the video is longer than allowed' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ad_media_assets a
                 where a.id = p_poster_asset_id and a.ad_account_id = p_account_id and a.media_type like 'image/%') then
    raise exception 'ads: the poster must be an image uploaded to this account' using errcode = '22023';
  end if;
  insert into public.ad_media_assets
    (ad_account_id, media_key, media_type, width, height, byte_size, sha256, uploaded_by, duration_ms, poster_asset_id)
  values
    (p_account_id, p_media_key, 'video/mp4', p_width, p_height, p_byte_size, p_sha256, p_user_id, p_duration_ms, p_poster_asset_id)
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end;
$$;
revoke all on function public.ads_register_video_asset(uuid, uuid, text, integer, integer, bigint, text, integer, uuid) from public, anon, authenticated;
grant execute on function public.ads_register_video_asset(uuid, uuid, text, integer, integer, bigint, text, integer, uuid) to service_role;

CREATE OR REPLACE FUNCTION public.ads_save_creative(p_account_id uuid, p_creative_id uuid, p_name text, p_media_asset_id uuid, p_headline text, p_primary_text text, p_cta text, p_destination_url text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_host text := public.ads_destination_host(btrim(coalesce(p_destination_url, '')));
  v_flags jsonb;
  v_id uuid;
  v_status text;
  v_format text;
begin
  perform public.ads_require(p_account_id, 'creatives.write');

  if v_host is null then
    raise exception 'ads: the destination must be a public https:// address' using errcode = '22023';
  end if;
  if public.ads_domain_blocked(v_host) then
    raise exception 'ads: this destination is not allowed on HIMMIH' using errcode = '22023';
  end if;
  if p_media_asset_id is null or not exists (
    select 1 from public.ad_media_assets m where m.id = p_media_asset_id and m.ad_account_id = p_account_id) then
    raise exception 'ads: upload an image or a video for this ad' using errcode = '22023';
  end if;
  -- An MP4 makes a VIDEO creative, anything else an IMAGE one: the file decides, never the client.
  select case when m.media_type = 'video/mp4' then 'VIDEO' else 'IMAGE' end into v_format
    from public.ad_media_assets m where m.id = p_media_asset_id;

  v_flags := public.ads_policy_screen(concat_ws(' ', p_name, p_headline, p_primary_text));
  if jsonb_array_length(v_flags -> 'blocked') > 0 then
    perform public.ads_audit('creative.blocked', p_account_id, 'ad_creative', p_creative_id, jsonb_build_object('flags', v_flags));
    raise exception 'ads: this content breaks HIMMIH advertising policy (%)',
      (select string_agg(x, ', ') from jsonb_array_elements_text(v_flags -> 'blocked') x) using errcode = '22023';
  end if;

  if p_creative_id is null then
    if (select count(*) from public.ad_creatives c where c.ad_account_id = p_account_id) >= 500 then
      raise exception 'ads: this account has reached its creative limit' using errcode = '54000';
    end if;
    insert into public.ad_creatives (ad_account_id, name, media_asset_id, format, headline, primary_text, cta,
                                     destination_url, destination_host, policy_flags, created_by)
    values (p_account_id, btrim(p_name), p_media_asset_id, v_format, btrim(p_headline), nullif(btrim(coalesce(p_primary_text, '')), ''),
            p_cta, btrim(p_destination_url), v_host, v_flags, auth.uid())
    returning id into v_id;
    perform public.ads_audit('creative.created', p_account_id, 'ad_creative', v_id, jsonb_build_object('flags', v_flags));
  else
    -- A creative attached to a campaign that is under review or live is frozen: editing it
    -- would change an approved ad without review.
    if exists (select 1 from public.ad_units u join public.ad_sets s on s.id = u.ad_set_id
               join public.ad_campaigns c on c.id = s.campaign_id
               where u.creative_id = p_creative_id
                 and c.status in ('PENDING_REVIEW', 'APPROVED', 'ACTIVE', 'LIMITED', 'PAUSED', 'SUSPENDED')) then
      raise exception 'ads: this creative is used by a campaign under review or running; duplicate it to make changes' using errcode = '22023';
    end if;
    update public.ad_creatives
       set name = btrim(p_name), media_asset_id = p_media_asset_id, format = v_format, headline = btrim(p_headline),
           primary_text = nullif(btrim(coalesce(p_primary_text, '')), ''), cta = p_cta,
           destination_url = btrim(p_destination_url), destination_host = v_host,
           policy_flags = v_flags, review_status = 'PENDING', review_note = null, updated_at = now()
     where id = p_creative_id and ad_account_id = p_account_id
    returning id, review_status into v_id, v_status;
    if v_id is null then
      raise exception 'ads: not found' using errcode = 'P0002';
    end if;
    perform public.ads_audit('creative.updated', p_account_id, 'ad_creative', v_id, jsonb_build_object('flags', v_flags));
  end if;

  return jsonb_build_object('id', v_id, 'policy_flags', v_flags);
exception
  when check_violation then
    raise exception 'ads: check the name, headline (60), text (300) and call to action' using errcode = '22023';
end;
$function$;

CREATE OR REPLACE FUNCTION public.ads_inventory_units(p_preview boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
               'video', case when ma.media_type = 'video/mp4' and pa.media_key is not null
                             then jsonb_build_object('url', '/media/' || ma.media_key, 'poster', '/media/' || pa.media_key,
                                                     'width', ma.width, 'height', ma.height, 'duration_ms', ma.duration_ms) end,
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
        left join public.ad_media_assets pa on pa.id = ma.poster_asset_id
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
$function$;
revoke all on function public.ads_inventory_units(boolean) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ads_list_creatives(p_account_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  perform public.ads_require(p_account_id, 'campaigns.read');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'format', c.format, 'headline', c.headline, 'primary_text', c.primary_text,
      'cta', c.cta, 'destination_url', c.destination_url, 'destination_host', c.destination_host,
      'review_status', c.review_status, 'review_note', c.review_note,
      'policy_review', c.policy_flags -> 'review', 'media_asset_id', c.media_asset_id,
      'media_key', m.media_key, 'width', m.width, 'height', m.height,
      'poster_key', pm.media_key, 'duration_ms', m.duration_ms, 'updated_at', c.updated_at
    ) order by c.updated_at desc)
    from public.ad_creatives c left join public.ad_media_assets m on m.id = c.media_asset_id
    left join public.ad_media_assets pm on pm.id = m.poster_asset_id
    where c.ad_account_id = p_account_id
  ), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ads_list_ads(p_account_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
                                     'width', m.width, 'height', m.height,
                                     'poster_key', pm.media_key, 'duration_ms', m.duration_ms)
    ) order by u.created_at desc)
    from public.ad_units u
    join public.ad_sets s on s.id = u.ad_set_id
    join public.ad_campaigns c on c.id = s.campaign_id
    join public.ad_creatives cr on cr.id = u.creative_id
    left join public.ad_media_assets m on m.id = cr.media_asset_id
    left join public.ad_media_assets pm on pm.id = m.poster_asset_id
    where u.ad_account_id = p_account_id
  ), '[]'::jsonb);
end;
$function$;

CREATE OR REPLACE FUNCTION public.ads_admin_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
                                              'destination_host', cr.destination_host, 'media_key', m.media_key, 'poster_key', pm.media_key,
                                              'format', cr.format, 'flags', cr.policy_flags))
          from public.ad_sets s join public.ad_units u on u.ad_set_id = s.id
          join public.ad_creatives cr on cr.id = u.creative_id
          left join public.ad_media_assets m on m.id = cr.media_asset_id
          left join public.ad_media_assets pm on pm.id = m.poster_asset_id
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
                                       'media_key', m.media_key, 'poster_key', pm.media_key, 'format', cr.format)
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
      left join public.ad_media_assets pm on pm.id = m.poster_asset_id
    ), '[]'::jsonb)
  );
end;
$function$;
