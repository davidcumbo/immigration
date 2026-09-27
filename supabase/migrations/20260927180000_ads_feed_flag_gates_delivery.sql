-- `ads.feed` actually gates feed delivery.
--
-- 20260927090000 repointed `public_feed_ads()` at the HIMMIH campaign tables but gated it only
-- on campaign eligibility — it consulted no `ads.*` flag, and neither did the legacy path it
-- replaced. So "the delivery flags are all false" gave false assurance: the only thing keeping
-- ads off the feed was that no campaign happened to be funded. Funding and approving one would
-- have started delivery to real users with nobody having turned anything on.
--
-- The flag is now the switch it is documented to be (`ads_settings.description` for this row
-- reads "Ads in the home feed"), and it is the LAST condition so an operator reading the plan
-- sees the kill switch rather than having to infer it from the absence of inventory.
--
-- Note for whoever flips it: the answer is cached. `/api/public/ads` sits behind Redis
-- (TTL.PUBLIC_FEED_ADS) and a Cloudflare edge tier (s-maxage=300), so turning this on or off
-- takes up to ~5 minutes to be visible. It is not an instant kill switch; to stop delivery
-- immediately, pause the campaign, which the selection re-reads on the same cache cycle.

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
    -- The kill switch. Without this, delivery started the moment a campaign was funded.
    and public.ads_flag('ads.feed')
  order by u.created_at desc
  limit 20;
$$;

revoke all on function public.public_feed_ads() from public, anon, authenticated;
grant execute on function public.public_feed_ads() to service_role;
