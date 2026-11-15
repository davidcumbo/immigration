-- HIMMIH Ads money path: Boost (promote_post), Lead forms, CONVERSION/pixel tokens, retargeting.
-- Messages (SEND_MESSAGE → page inbox) already shipped in 20261115010000.

-- ---------------------------------------------------------------------------
-- 0. Delivery events: CONVERSION + NOTIFICATIONS on the table check
-- ---------------------------------------------------------------------------
alter table public.ad_delivery_events drop constraint if exists ad_delivery_events_event_type_check;
alter table public.ad_delivery_events add constraint ad_delivery_events_event_type_check
  check (event_type = any (array[
    'IMPRESSION', 'VIEWABLE', 'CLICK', 'LINK_CLICK', 'VIDEO_COMPLETE', 'NOT_RELEVANT', 'CONVERSION'
  ]));

alter table public.ad_delivery_events drop constraint if exists ad_delivery_events_placement_check;
alter table public.ad_delivery_events add constraint ad_delivery_events_placement_check
  check (placement = any (array[
    'FEED', 'SHORTS', 'STORIES', 'EXPLORE', 'SEARCH', 'PANFILO_SPONSORED', 'NOTIFICATIONS'
  ]));

-- ---------------------------------------------------------------------------
-- 1. Boost — promote a social post into Ads Manager (source = promote_post)
-- ---------------------------------------------------------------------------
update public.ads_settings
   set value = 'true'::jsonb, updated_at = now()
 where key = 'ads.promote_post' and value is distinct from 'true'::jsonb;

create or replace function public.ads_promote_post_targets(p_post_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_post public.posts%rowtype;
begin
  if v_uid is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  if p_post_id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if not public.ads_flag('ads.promote_post') then
    raise exception 'ads: promote post is switched off' using errcode = '42501';
  end if;
  select * into v_post from public.posts p where p.id = p_post_id and p.status = 'approved';
  if v_post.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  -- Author, or a page post the advertiser account is linked to.
  if v_post.author_id is distinct from v_uid
     and (v_post.business_id is null
          or not exists (
            select 1 from public.ad_accounts a
            join public.ad_account_members m on m.ad_account_id = a.id and m.user_id = v_uid
            where a.business_page_id = v_post.business_id
              and public.ads_role_allows(m.role, 'campaigns.write')
          )) then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) order by a.name)
      from public.ad_accounts a
      join public.ad_account_members m on m.ad_account_id = a.id and m.user_id = v_uid
     where a.status is distinct from 'closed'
       and public.ads_role_allows(m.role, 'campaigns.write')
       and (
         v_post.author_id = v_uid
         or (v_post.business_id is not null and a.business_page_id = v_post.business_id)
       )
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.ads_promote_post_targets(uuid) from public, anon;
grant execute on function public.ads_promote_post_targets(uuid) to authenticated;

create or replace function public.ads_post_promote_reference(p_account_id uuid, p_post_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_post public.posts%rowtype;
  v_uid uuid := auth.uid();
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  if not public.ads_flag('ads.promote_post') then
    raise exception 'ads: promote post is switched off' using errcode = '42501';
  end if;
  select * into v_post from public.posts p where p.id = p_post_id and p.status = 'approved';
  if v_post.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if v_post.author_id is distinct from v_uid
     and not exists (
       select 1 from public.ad_accounts a
        where a.id = p_account_id
          and v_post.business_id is not null
          and a.business_page_id = v_post.business_id
     ) then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'id', v_post.id,
    'title', coalesce(nullif(btrim(v_post.title), ''), left(coalesce(v_post.content, ''), 80)),
    'path', '/post/' || v_post.id::text,
    'has_image', v_post.image_url is not null and length(btrim(v_post.image_url)) > 0
  );
end;
$$;
revoke all on function public.ads_post_promote_reference(uuid, uuid) from public, anon;
grant execute on function public.ads_post_promote_reference(uuid, uuid) to authenticated;

create or replace function public.ads_mark_campaign_promote_post(p_account_id uuid, p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  perform public.ads_require(p_account_id, 'campaigns.write');
  update public.ad_campaigns c
     set source = 'promote_post', updated_at = now()
   where c.id = p_campaign_id
     and c.ad_account_id = p_account_id
     and c.status in ('DRAFT', 'PENDING_PAYMENT', 'REJECTED')
     and c.source = 'ads_manager';
  if not found then
    -- Already marked, or not editable — not an error for the builder.
    null;
  end if;
end;
$$;
revoke all on function public.ads_mark_campaign_promote_post(uuid, uuid) from public, anon;
grant execute on function public.ads_mark_campaign_promote_post(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Lead Ads — first-party form on HIMMIH (no advertiser HTML)
-- ---------------------------------------------------------------------------
create table if not exists public.ad_leads (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  ad_unit_id uuid not null references public.ad_units(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  phone text,
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint ad_leads_name_len check (char_length(full_name) between 1 and 120),
  constraint ad_leads_email_len check (char_length(email) between 3 and 254),
  constraint ad_leads_phone_len check (phone is null or char_length(phone) between 5 and 40)
);
create unique index if not exists ad_leads_one_per_viewer_unit
  on public.ad_leads (ad_unit_id, viewer_id);
create index if not exists ad_leads_account_created on public.ad_leads (ad_account_id, created_at desc);
alter table public.ad_leads enable row level security;
-- No direct client access; only SECURITY DEFINER RPCs.
revoke all on table public.ad_leads from public, anon, authenticated;

create or replace function public.ads_submit_lead(
  p_unit_id uuid,
  p_full_name text,
  p_email text,
  p_phone text default null,
  p_placement text default 'FEED'
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_full_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_placement text := upper(coalesce(p_placement, 'FEED'));
  v_row record;
  v_lead_id uuid;
begin
  if v_uid is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 120 then
    raise exception 'ads: invalid name' using errcode = '22023';
  end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or char_length(v_email) > 254 then
    raise exception 'ads: invalid email' using errcode = '22023';
  end if;
  if v_phone is not null and (char_length(v_phone) < 5 or char_length(v_phone) > 40) then
    raise exception 'ads: invalid phone' using errcode = '22023';
  end if;
  if v_placement not in ('FEED', 'SHORTS', 'STORIES', 'EXPLORE', 'SEARCH', 'PANFILO_SPONSORED', 'NOTIFICATIONS') then
    raise exception 'ads: invalid placement' using errcode = '22023';
  end if;

  select u.id as unit_id, c.id as campaign_id, c.ad_account_id, c.objective, c.status as campaign_status,
         cr.review_status, u.status as unit_status
    into v_row
    from public.ad_units u
    join public.ad_sets s on s.id = u.ad_set_id
    join public.ad_campaigns c on c.id = s.campaign_id
    join public.ad_creatives cr on cr.id = u.creative_id
   where u.id = p_unit_id;

  if v_row.unit_id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if v_row.objective is distinct from 'LEADS' then
    raise exception 'ads: this ad is not collecting leads' using errcode = '22023';
  end if;
  if v_row.campaign_status not in ('ACTIVE', 'LIMITED')
     or v_row.unit_status <> 'ACTIVE'
     or v_row.review_status <> 'APPROVED' then
    raise exception 'ads: not available' using errcode = '22023';
  end if;

  insert into public.ad_leads (ad_account_id, campaign_id, ad_unit_id, viewer_id, full_name, email, phone)
  values (v_row.ad_account_id, v_row.campaign_id, v_row.unit_id, v_uid, v_name, v_email, v_phone)
  on conflict (ad_unit_id, viewer_id) do update
    set full_name = excluded.full_name,
        email = excluded.email,
        phone = excluded.phone,
        consent_at = now()
  returning id into v_lead_id;

  -- On-platform conversion (not billable by itself — rollup counts it as a conversion metric).
  insert into public.ad_delivery_events (
    ad_unit_id, campaign_id, ad_account_id, user_id, event_type, placement,
    idempotency_key, billable, signals, viewer_country
  ) values (
    v_row.unit_id, v_row.campaign_id, v_row.ad_account_id, v_uid, 'CONVERSION', v_placement,
    left('lead:' || v_row.unit_id::text || ':' || v_uid::text || ':' || to_char(now() at time zone 'utc', 'YYYYMMDDHH24'), 200),
    false,
    jsonb_build_object('kind', 'lead', 'lead_id', v_lead_id),
    null
  )
  on conflict (idempotency_key) do nothing;

  return jsonb_build_object('id', v_lead_id, 'ok', true);
end;
$$;
revoke all on function public.ads_submit_lead(uuid, text, text, text, text) from public, anon;
grant execute on function public.ads_submit_lead(uuid, text, text, text, text) to authenticated;

create or replace function public.ads_list_leads(p_account_id uuid, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  perform public.ads_require(p_account_id, 'reports.read');
  return coalesce((
    select jsonb_agg(row_json order by created_at desc)
      from (
        select jsonb_build_object(
                 'id', l.id,
                 'campaign_id', l.campaign_id,
                 'ad_unit_id', l.ad_unit_id,
                 'full_name', l.full_name,
                 'email', l.email,
                 'phone', l.phone,
                 'created_at', l.created_at
               ) as row_json,
               l.created_at
          from public.ad_leads l
         where l.ad_account_id = p_account_id
         order by l.created_at desc
         limit v_limit offset v_offset
      ) q
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.ads_list_leads(uuid, integer, integer) from public, anon;
grant execute on function public.ads_list_leads(uuid, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Pixel / site conversion tokens (click → advertiser site → conversion)
-- ---------------------------------------------------------------------------
create table if not exists public.ad_conversion_tokens (
  token text primary key,
  ad_unit_id uuid not null references public.ad_units(id) on delete cascade,
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  viewer_id uuid references auth.users(id) on delete set null,
  placement text not null,
  created_at timestamptz not null default now(),
  converted_at timestamptz,
  constraint ad_conversion_tokens_token_len check (char_length(token) between 16 and 128),
  constraint ad_conversion_tokens_placement_check check (placement = any (array[
    'FEED', 'SHORTS', 'STORIES', 'EXPLORE', 'SEARCH', 'PANFILO_SPONSORED', 'NOTIFICATIONS'
  ]))
);
create index if not exists ad_conversion_tokens_unit_created on public.ad_conversion_tokens (ad_unit_id, created_at desc);
alter table public.ad_conversion_tokens enable row level security;
revoke all on table public.ad_conversion_tokens from public, anon, authenticated;

create or replace function public.ads_mint_conversion_token(
  p_user_id uuid,
  p_unit_id uuid,
  p_placement text,
  p_token text
)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_placement text := upper(coalesce(p_placement, ''));
  v_token text := left(btrim(coalesce(p_token, '')), 128);
  v_row record;
begin
  if p_user_id is null or p_unit_id is null or char_length(v_token) < 16 then
    return;
  end if;
  if v_placement not in ('FEED', 'SHORTS', 'STORIES', 'EXPLORE', 'SEARCH', 'PANFILO_SPONSORED', 'NOTIFICATIONS') then
    return;
  end if;
  select u.id as unit_id, c.id as campaign_id, c.ad_account_id
    into v_row
    from public.ad_units u
    join public.ad_sets s on s.id = u.ad_set_id
    join public.ad_campaigns c on c.id = s.campaign_id
   where u.id = p_unit_id and u.status = 'ACTIVE' and c.status in ('ACTIVE', 'LIMITED');
  if v_row.unit_id is null then
    return;
  end if;
  insert into public.ad_conversion_tokens (token, ad_unit_id, campaign_id, ad_account_id, viewer_id, placement)
  values (v_token, v_row.unit_id, v_row.campaign_id, v_row.ad_account_id, p_user_id, v_placement)
  on conflict (token) do nothing;
end;
$$;
revoke all on function public.ads_mint_conversion_token(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.ads_mint_conversion_token(uuid, uuid, text, text) to service_role;

create or replace function public.ads_record_site_conversion(p_token text, p_event_name text default 'conversion')
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_token text := left(btrim(coalesce(p_token, '')), 128);
  v_name text := left(lower(btrim(coalesce(p_event_name, 'conversion'))), 40);
  v_row public.ad_conversion_tokens%rowtype;
begin
  if char_length(v_token) < 16 or v_name !~ '^[a-z][a-z0-9_]{0,39}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  select * into v_row from public.ad_conversion_tokens t where t.token = v_token for update;
  if v_row.token is null then
    return jsonb_build_object('ok', false, 'reason', 'unknown');
  end if;
  if v_row.converted_at is not null then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  if v_row.created_at < now() - interval '7 days' then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;

  update public.ad_conversion_tokens set converted_at = now() where token = v_token;

  insert into public.ad_delivery_events (
    ad_unit_id, campaign_id, ad_account_id, user_id, event_type, placement,
    idempotency_key, billable, signals, viewer_country
  ) values (
    v_row.ad_unit_id, v_row.campaign_id, v_row.ad_account_id, v_row.viewer_id, 'CONVERSION', v_row.placement,
    left('site:' || v_token || ':' || v_name, 200),
    false,
    jsonb_build_object('kind', 'site', 'event', v_name, 'token', v_token),
    null
  )
  on conflict (idempotency_key) do nothing;

  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ads_record_site_conversion(text, text) from public, anon, authenticated;
grant execute on function public.ads_record_site_conversion(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Retargeting — engaged_page_ids in targeting allowlist
-- ---------------------------------------------------------------------------
create or replace function public.ads_normalize_targeting(p_targeting jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_key text;
  v_out jsonb := '{}'::jsonb;
  v_arr jsonb;
  v_item text;
  v_items text[];
begin
  if p_targeting is null or p_targeting = 'null'::jsonb then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p_targeting) <> 'object' then
    raise exception 'ads: invalid targeting' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_targeting) loop
    if v_key not in ('destination_countries', 'current_countries', 'languages', 'contexts', 'engaged_page_ids') then
      raise exception 'ads: unsupported targeting option' using errcode = '22023';
    end if;
    v_arr := p_targeting -> v_key;
    if jsonb_typeof(v_arr) <> 'array' or jsonb_array_length(v_arr) > 50 then
      raise exception 'ads: invalid targeting list' using errcode = '22023';
    end if;
    v_items := '{}';
    for v_item in select jsonb_array_elements_text(v_arr) loop
      if v_key in ('destination_countries', 'current_countries') and v_item !~ '^[A-Z]{2}$' then
        raise exception 'ads: invalid country in targeting' using errcode = '22023';
      elsif v_key = 'languages' and v_item !~ '^[a-z]{2}$' then
        raise exception 'ads: invalid language in targeting' using errcode = '22023';
      elsif v_key = 'contexts' and not exists (
        select 1 from public.ad_context_categories c where c.code = v_item and c.active) then
        raise exception 'ads: unknown context category' using errcode = '22023';
      elsif v_key = 'engaged_page_ids' and v_item !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'ads: invalid engaged page id' using errcode = '22023';
      end if;
      if not (v_item = any (v_items)) then
        v_items := v_items || v_item;
      end if;
    end loop;
    if cardinality(v_items) > 0 then
      v_out := v_out || jsonb_build_object(v_key, to_jsonb(v_items));
    end if;
  end loop;
  return v_out;
end;
$$;
revoke all on function public.ads_normalize_targeting(jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Inventory: objective + engaged_page_ids in targeting payload
-- ---------------------------------------------------------------------------
-- Patch live inventory: add objective; targeting already reads from ad_sets.targeting JSON.
do $inv$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.ads_inventory_units(boolean)'::regprocedure);
  if v_def not like '%''objective'', c.objective%' and v_def like '%''format'', cr.format%' then
    v_def := replace(v_def,
      '''format'', cr.format,',
      '''objective'', c.objective, ''format'', cr.format,');
    execute v_def;
  end if;
end
$inv$;

-- ---------------------------------------------------------------------------
-- 6. Ingest: accept CONVERSION + NOTIFICATIONS; mint token on LINK_CLICK with click_id
-- ---------------------------------------------------------------------------
do $ingest$
declare
  v_def text;
  v_old_types text := '''IMPRESSION'', ''VIEWABLE'', ''CLICK'', ''LINK_CLICK'', ''VIDEO_COMPLETE'', ''NOT_RELEVANT''';
  v_new_types text := '''IMPRESSION'', ''VIEWABLE'', ''CLICK'', ''LINK_CLICK'', ''VIDEO_COMPLETE'', ''NOT_RELEVANT'', ''CONVERSION''';
  v_old_pl text := '''FEED'', ''SHORTS'', ''STORIES'', ''EXPLORE'', ''SEARCH'', ''PANFILO_SPONSORED''';
  v_new_pl text := '''FEED'', ''SHORTS'', ''STORIES'', ''EXPLORE'', ''SEARCH'', ''PANFILO_SPONSORED'', ''NOTIFICATIONS''';
begin
  v_def := pg_get_functiondef('public.ads_ingest_events_v2(uuid,text,jsonb,boolean)'::regprocedure);
  if position(v_new_types in v_def) = 0 and position(v_old_types in v_def) > 0 then
    v_def := replace(v_def, v_old_types, v_new_types);
  end if;
  if position('''NOTIFICATIONS''' in v_def) = 0 and position(v_old_pl in v_def) > 0 then
    v_def := replace(v_def, v_old_pl, v_new_pl);
  elsif position(v_old_pl || ', ''NOTIFICATIONS''' in v_def) = 0
        and position('''PANFILO_SPONSORED'', ''NOTIFICATIONS''' in v_def) = 0
        and position('''PANFILO_SPONSORED''' in v_def) > 0 then
    -- already may include NOTIFICATIONS from prior migration
    null;
  end if;
  -- CONVERSION is never billable
  if v_def like '%v_type = ''LINK_CLICK''%' and v_def not like '%v_type = ''CONVERSION''%' then
    v_def := replace(v_def,
      'v_billable := v_type in (''VIEWABLE'', ''LINK_CLICK'');',
      'v_billable := v_type in (''VIEWABLE'', ''LINK_CLICK'') and v_type is distinct from ''CONVERSION'';');
  end if;
  execute v_def;
end
$ingest$;

-- After a successful LINK_CLICK accept, mint conversion token when signals.click_id is present.
-- Implemented as a small wrapper trigger on ad_delivery_events insert.
create or replace function public.ads_delivery_events_mint_token()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_click text;
begin
  if new.event_type = 'LINK_CLICK' and new.reject_reason is null and new.signals ? 'click_id' then
    v_click := left(btrim(coalesce(new.signals ->> 'click_id', '')), 128);
    if char_length(v_click) >= 16 then
      insert into public.ad_conversion_tokens (token, ad_unit_id, campaign_id, ad_account_id, viewer_id, placement)
      values (v_click, new.ad_unit_id, new.campaign_id, new.ad_account_id, new.user_id, new.placement)
      on conflict (token) do nothing;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists ad_delivery_events_mint_token on public.ad_delivery_events;
create trigger ad_delivery_events_mint_token
  after insert on public.ad_delivery_events
  for each row execute function public.ads_delivery_events_mint_token();

-- ---------------------------------------------------------------------------
-- 7. Rollup: count CONVERSION into ad_daily_metrics.conversions
-- ---------------------------------------------------------------------------
do $rollup$
declare
  v_def text;
begin
  v_def := pg_get_functiondef('public.ads_rollup_delivery()'::regprocedure);
  if v_def like '%as completions,%' and v_def not like '%as conversions,%' then
    v_def := replace(v_def,
      'count(*) filter (where e.reject_reason is null and e.event_type = ''VIDEO_COMPLETE'') as completions,',
      'count(*) filter (where e.reject_reason is null and e.event_type = ''VIDEO_COMPLETE'') as completions,'
      || E'\n           count(*) filter (where e.reject_reason is null and e.event_type = ''CONVERSION'') as conversions,');
  end if;
  if position('v_row.link_clicks, 0, v_row.completions' in v_def) > 0 then
    v_def := replace(v_def,
      'v_row.link_clicks, 0, v_row.completions',
      'v_row.link_clicks, coalesce(v_row.conversions, 0), v_row.completions');
  end if;
  if v_def like '%clicks = public.ad_daily_metrics.clicks + excluded.clicks,%'
     and v_def not like '%conversions = public.ad_daily_metrics.conversions + excluded.conversions%' then
    v_def := replace(v_def,
      'clicks               = public.ad_daily_metrics.clicks + excluded.clicks,',
      'clicks               = public.ad_daily_metrics.clicks + excluded.clicks,'
      || E'\n      conversions          = public.ad_daily_metrics.conversions + excluded.conversions,');
  end if;
  execute v_def;
end
$rollup$;

-- ---------------------------------------------------------------------------
-- 8. Business / Panfilo: list leads on a linked Ads account
-- ---------------------------------------------------------------------------
create or replace function public.business_ads_list_leads(
  p_org_id uuid,
  p_account_id uuid,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'reports.read');
  begin
    return public.ads_list_leads(p_account_id, p_limit, p_offset);
  exception when others then
    if SQLERRM like 'ads:%' then
      raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
    end if;
    raise;
  end;
end;
$$;
revoke all on function public.business_ads_list_leads(uuid, uuid, integer, integer) from public, anon;
grant execute on function public.business_ads_list_leads(uuid, uuid, integer, integer) to authenticated;
