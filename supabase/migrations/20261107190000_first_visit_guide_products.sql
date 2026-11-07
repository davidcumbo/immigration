-- The first-visit guide in HIMMIH Ads and HIMMIH Business (docs/guia-primeira-vez.md §4): their chapters
-- join the list, and each product gets its own door to the member's progress.
--
-- WHY OWN DOORS. The Ads and Business gateways call only functions named after their product
-- (worker/ads/api.ts ADS_RPC_ALLOWLIST: `ads_*`; worker/business/api.ts BUSINESS_RPC_ALLOWLIST:
-- `business_*`; both rules are tested). So rather than open the gateways to first_visit_guide_*, each
-- product has two small functions that call them AS THE MEMBER (security invoker) and reach only that
-- product's chapters: ads_guide_* reads and writes `ads_*` chapters, business_guide_* `biz_*` ones. A
-- product can never move another product's chapter, or the social app's.
--
-- Everything else stays as 20261107180000 set it: one row per member and chapter, fail-closed, a
-- finished chapter never reopens, the switch in platform_settings applies to all three products.
--
-- Idempotent. REHEARSE before applying: inside BEGIN … ROLLBACK (supabase/tests/first_visit_guide_live.mjs
-- --products), then the suites (AGENTS.md); supabase/tests/first_visit_guide.sql runs in CI.

-- ── The chapters of the three products ──────────────────────────────────────────────────────

create or replace function public.first_visit_guide_chapters()
returns text[]
language sql
immutable
parallel safe
as $$
  -- Keep in step with src/guide/core.ts (SOCIAL_, ADS_ and BUSINESS_GUIDE_CHAPTERS).
  select array[
    -- the social app (immitrip.com)
    'feed', 'menu', 'journey', 'interview', 'read_aloud', 'community', 'country_community', 'communities',
    'groups', 'group', 'relationships', 'jobs', 'talent', 'specialists', 'services', 'market',
    'events', 'event_create', 'shorts', 'pins', 'turismo', 'accessibility',
    -- HIMMIH Ads (ads.immitrip.com)
    'ads_start', 'ads_overview', 'ads_campaigns', 'ads_builder', 'ads_creatives', 'ads_billing', 'ads_reports', 'ads_team',
    -- HIMMIH Business (business.immitrip.com)
    'biz_start', 'biz_create', 'biz_verify', 'biz_members', 'biz_jobs', 'biz_job_editor', 'biz_talents', 'biz_panfilo',
    'biz_plan', 'biz_market'
  ]::text[]
$$;

-- ── One product's view of the guide ─────────────────────────────────────────────────────────

create or replace function public.first_visit_guide_scoped(p_state jsonb, p_prefix text)
returns jsonb
language sql
immutable
parallel safe
as $$
  -- {enabled, chapters} with only the chapters whose name starts with p_prefix.
  select jsonb_build_object(
    'enabled', coalesce((p_state ->> 'enabled')::boolean, false),
    'chapters', coalesce(
      (select jsonb_object_agg(key, value)
         from jsonb_each(coalesce(p_state -> 'chapters', '{}'::jsonb))
        where left(key, length(p_prefix)) = p_prefix),
      '{}'::jsonb))
$$;

revoke all on function public.first_visit_guide_scoped(jsonb, text) from public, anon;
grant execute on function public.first_visit_guide_scoped(jsonb, text) to authenticated;

comment on function public.first_visit_guide_scoped(jsonb, text) is
  'The guide''s state {enabled, chapters} narrowed to one product''s chapters (by name prefix).';

-- ── HIMMIH Ads ──────────────────────────────────────────────────────────────────────────────

create or replace function public.ads_guide_get()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select public.first_visit_guide_scoped(public.first_visit_guide_get(), 'ads_')
$$;

create or replace function public.ads_guide_set(p_chapter text, p_step integer, p_done boolean default false)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
begin
  if p_chapter is null or left(p_chapter, 4) <> 'ads_' then
    raise exception 'Not a HIMMIH Ads guide chapter' using errcode = '22023';
  end if;
  return public.first_visit_guide_scoped(public.first_visit_guide_set(p_chapter, p_step, p_done), 'ads_');
end;
$$;

revoke all on function public.ads_guide_get() from public, anon;
revoke all on function public.ads_guide_set(text, integer, boolean) from public, anon;
grant execute on function public.ads_guide_get() to authenticated;
grant execute on function public.ads_guide_set(text, integer, boolean) to authenticated;

comment on function public.ads_guide_get() is
  'HIMMIH Ads'' first-visit guide for the signed-in member: {enabled, chapters} with the ads_* chapters only.';
comment on function public.ads_guide_set(text, integer, boolean) is
  'Records the member''s step in a HIMMIH Ads guide chapter (ads_* only). A done chapter stays done.';

-- ── HIMMIH Business ─────────────────────────────────────────────────────────────────────────

create or replace function public.business_guide_get()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select public.first_visit_guide_scoped(public.first_visit_guide_get(), 'biz_')
$$;

create or replace function public.business_guide_set(p_chapter text, p_step integer, p_done boolean default false)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
begin
  if p_chapter is null or left(p_chapter, 4) <> 'biz_' then
    raise exception 'Not a HIMMIH Business guide chapter' using errcode = '22023';
  end if;
  return public.first_visit_guide_scoped(public.first_visit_guide_set(p_chapter, p_step, p_done), 'biz_');
end;
$$;

revoke all on function public.business_guide_get() from public, anon;
revoke all on function public.business_guide_set(text, integer, boolean) from public, anon;
grant execute on function public.business_guide_get() to authenticated;
grant execute on function public.business_guide_set(text, integer, boolean) to authenticated;

comment on function public.business_guide_get() is
  'HIMMIH Business'' first-visit guide for the signed-in member: {enabled, chapters} with the biz_* chapters only.';
comment on function public.business_guide_set(text, integer, boolean) is
  'Records the member''s step in a HIMMIH Business guide chapter (biz_* only). A done chapter stays done.';
