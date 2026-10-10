-- The organization's own page on HIMMIH (owner, 2026-10-10): every organization's name opens a page
-- that shows everything about it, shaped like a shop front — a cover and a round logo, its name,
-- three facts (reviews, sales, place), a search, its categories, its products, its open jobs and
-- an "about". The logo and the cover are uploaded in HIMMIH Business (organization settings).
--
-- Reads go through the Worker (GET /api/org/page), which calls org_public_page as the viewer; the
-- browser reaches no table and no function of this migration directly.
--
--   1. organizations.logo_url / cover_url — only an image the Business Worker stored for THIS
--      organization (/media/org-branding/<org>/<uuid>.<jpg|png|webp>), enforced by a CHECK.
--   2. business_org_can_brand(org)      — the Worker's permission check before it stores an upload.
--   3. business_set_org_branding(org, logo, cover) — saves both (org.manage), audited.
--   4. business_get_organization        — now also returns logo_url and cover_url.
--   5. org_public_page(org, query, subcategory, offset) — the page itself, for a signed-in member.

-- ── 1. The pictures ────────────────────────────────────────────────────────────────────

create or replace function public.business_org_branding_path_ok(p_org_id uuid, p_url text)
returns boolean language sql immutable
set search_path = pg_catalog, public
as $$
  select p_url is null
      or p_url ~ ('^/media/org-branding/' || p_org_id::text
                  || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$');
$$;
-- A CHECK runs with the privileges of the role doing the write (the HIMMIH BUY lesson of
-- 2026-10-07): every role that may write organizations keeps EXECUTE on this pure regex test.
revoke all on function public.business_org_branding_path_ok(uuid, text) from public, anon;
grant execute on function public.business_org_branding_path_ok(uuid, text) to authenticated, service_role;

alter table public.organizations
  add column if not exists logo_url text,
  add column if not exists cover_url text;

alter table public.organizations drop constraint if exists organizations_logo_url_path;
alter table public.organizations
  add constraint organizations_logo_url_path check (public.business_org_branding_path_ok(id, logo_url));
alter table public.organizations drop constraint if exists organizations_cover_url_path;
alter table public.organizations
  add constraint organizations_cover_url_path check (public.business_org_branding_path_ok(id, cover_url));

-- ── 2. May the caller upload a picture for this organization? ─────────────────────────────

create or replace function public.business_org_can_brand(p_org_id uuid)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_require(p_org_id, 'org.manage');
  return true;
end;
$$;
revoke all on function public.business_org_can_brand(uuid) from public, anon;
grant execute on function public.business_org_can_brand(uuid) to authenticated;

-- ── 3. Save the logo and the cover ────────────────────────────────────────────────────────

create or replace function public.business_set_org_branding(p_org_id uuid, p_logo_url text, p_cover_url text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
  v_cover text := nullif(btrim(coalesce(p_cover_url, '')), '');
begin
  perform public.business_require(p_org_id, 'org.manage');
  if not public.business_org_branding_path_ok(p_org_id, v_logo) or not public.business_org_branding_path_ok(p_org_id, v_cover) then
    raise exception 'business: upload the image again' using errcode = '22023';
  end if;
  update public.organizations
     set logo_url = v_logo, cover_url = v_cover, updated_at = now()
   where id = p_org_id;
  perform public.business_audit('organization.branding_updated', p_org_id, 'organization', p_org_id,
    jsonb_build_object('logo', v_logo is not null, 'cover', v_cover is not null));
  return jsonb_build_object('logo_url', v_logo, 'cover_url', v_cover);
end;
$$;
revoke all on function public.business_set_org_branding(uuid, text, text) from public, anon;
grant execute on function public.business_set_org_branding(uuid, text, text) to authenticated;

-- ── 4. The organization as its members see it, now with its pictures ──────────────────────

create or replace function public.business_get_organization(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.business_require(p_org_id, 'org.read');
  v_org public.organizations%rowtype;
  v_tax public.organization_tax_ids%rowtype;
begin
  select * into v_org from public.organizations o where o.id = p_org_id;
  select * into v_tax from public.organization_tax_ids t where t.organization_id = p_org_id;
  return jsonb_build_object(
    'id', v_org.id, 'name', v_org.name, 'legal_name', v_org.legal_name, 'org_type', v_org.org_type,
    'industry', v_org.industry, 'size_band', v_org.size_band, 'country_code', v_org.country_code,
    'city', v_org.city, 'website_url', v_org.website_url, 'description', v_org.description,
    'logo_url', v_org.logo_url, 'cover_url', v_org.cover_url,
    'status', v_org.status, 'verification_status', v_org.verification_status,
    'created_at', v_org.created_at, 'role', v_role,
    'tax_id', jsonb_build_object('country_code', v_tax.country_code, 'masked', public.business_mask_tax_id(v_tax.tax_id)),
    'member_count', (select count(*) from public.organization_members m where m.organization_id = p_org_id),
    'page', (select jsonb_build_object('id', b.id, 'name', coalesce(b.business_name, b.name))
             from public.business_profiles b where b.id = v_org.business_page_id),
    'latest_verification', (
      select jsonb_build_object('id', v.id, 'status', v.status, 'created_at', v.created_at,
                                'reviewed_at', v.reviewed_at, 'review_note', v.review_note)
      from public.organization_verifications v
      where v.organization_id = p_org_id and public.business_role_allows(v_role, 'verification.manage')
      order by v.created_at desc limit 1
    )
  );
end;
$$;

-- ── 5. The organization's page ────────────────────────────────────────────────────────────
-- Products follow HIMMIH BUY's own rule (market_browse): on show only from a VERIFIED organization
-- while the shop is open. Jobs follow HIMMIH Talent's (talent_job_is_public). An organization that
-- is suspended or closed has no page. There is no review system yet, so no rating is returned: a
-- listing's `rating` column is a default, not what buyers said.

create or replace function public.org_public_page(
  p_org_id uuid,
  p_query text default null,
  p_subcategory text default null,
  p_offset integer default 0
)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_org public.organizations%rowtype;
  v_query text := nullif(btrim(left(coalesce(p_query, ''), 80)), '');
  v_sub text := nullif(btrim(coalesce(p_subcategory, '')), '');
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 10000);
  v_shop boolean;
  v_jobs boolean := public.business_flag('business.talent.enabled');
  v_products jsonb := '[]'::jsonb;
  v_has_more boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Não autorizado.' using errcode = '42501';
  end if;
  select * into v_org from public.organizations o where o.id = p_org_id and o.status = 'active';
  if not found then
    raise exception 'business: not found' using errcode = 'P0002';
  end if;
  if v_sub is not null and not public.market_subcategory_valid(v_sub) then
    v_sub := null;
  end if;
  v_shop := public.business_flag('business.market.enabled') and v_org.verification_status = 'VERIFIED';

  if v_shop then
    select coalesce(jsonb_agg(x.item order by x.k desc, x.id desc), '[]'::jsonb) into v_products
      from (
        select m.id, coalesce(m.published_at, m.created_at) as k,
               public.market_listing_json(m, v_org, false)
                 || jsonb_build_object('is_mine', public.business_member_role(m.organization_id) is not null) as item
          from public.market_items m
         where m.organization_id = v_org.id and m.status = 'active'
           and (v_sub is null or m.subcategory = v_sub)
           and (v_query is null or strpos(lower(m.name), lower(v_query)) > 0)
         order by k desc, m.id desc
        offset v_offset
         limit 25
      ) x;
    -- One more than a page was asked for: its presence is the "Ver mais", and it is not shown.
    if jsonb_array_length(v_products) > 24 then
      v_has_more := true;
      v_products := v_products - 24;
    end if;
  end if;

  return jsonb_build_object(
    'organization', jsonb_build_object(
      'id', v_org.id, 'name', v_org.name, 'org_type', v_org.org_type, 'industry', v_org.industry,
      'size_band', v_org.size_band, 'country_code', v_org.country_code, 'city', v_org.city,
      'website_url', v_org.website_url, 'description', v_org.description,
      'verified', v_org.verification_status = 'VERIFIED',
      'logo_url', v_org.logo_url, 'cover_url', v_org.cover_url
    ),
    'viewer_is_member', public.business_member_role(v_org.id) is not null,
    'shop_open', v_shop,
    'stats', jsonb_build_object(
      'sales', case when v_shop then (select coalesce(sum(m.sales_count), 0) from public.market_items m where m.organization_id = v_org.id) else 0 end,
      'products', case when v_shop then (select count(*) from public.market_items m where m.organization_id = v_org.id and m.status = 'active') else 0 end,
      'open_jobs', case when v_jobs then (select count(*) from public.talent_jobs j where j.organization_id = v_org.id and public.talent_job_is_public(j, v_org)) else 0 end
    ),
    'categories', case when v_shop then coalesce((
      select jsonb_agg(jsonb_build_object('id', c.subcategory, 'count', c.n) order by c.n desc, c.subcategory)
        from (select m.subcategory, count(*) as n from public.market_items m
               where m.organization_id = v_org.id and m.status = 'active' group by m.subcategory) c
    ), '[]'::jsonb) else '[]'::jsonb end,
    'products', v_products,
    'has_more', v_has_more,
    'jobs', case when v_jobs then coalesce((
      select jsonb_agg(x.item order by x.published_at desc)
        from (select j.published_at, public.talent_public_job_json(j, v_org) as item
                from public.talent_jobs j
               where j.organization_id = v_org.id and public.talent_job_is_public(j, v_org)
               order by j.published_at desc
               limit 20) x
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;
revoke all on function public.org_public_page(uuid, text, text, integer) from public, anon;
grant execute on function public.org_public_page(uuid, text, text, integer) to authenticated;
