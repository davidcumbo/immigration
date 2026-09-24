-- HIMMIH Ads — read models and staff administration.
--
-- Every screen of Ads Manager is served by ONE of these RPCs in ONE round trip. They read the
-- small projections (ledger balances, campaign budgets, daily metric rollups) rather than
-- scanning raw events, so opening the dashboard costs a handful of index lookups no matter
-- how much an account has delivered.
--
-- Staff RPCs are separate from advertiser RPCs on purpose: a staff action is always audited
-- as staff ('staff' actor_kind), and no advertiser RPC grants staff extra power.

-- ---------------------------------------------------------------------------
-- 1. Advertiser reads
-- ---------------------------------------------------------------------------

create or replace function public.ads_bootstrap()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'access', public.ads_access(),
    'config', public.ads_config(),
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'tier', a.tier, 'advertiser_type', a.advertiser_type,
        'verification_level', a.verification_level, 'status', a.status, 'role', m.role,
        'currency', a.currency
      ) order by a.name)
      from public.ad_account_members m join public.ad_accounts a on a.id = m.ad_account_id
      where m.user_id = v_uid and a.status = 'active'
    ), '[]'::jsonb),
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'account_name', a.name, 'role', i.role, 'expires_at', i.expires_at,
        'invited_by', (select p.full_name from public.profiles p where p.id = i.invited_by)
      ) order by i.created_at desc)
      from public.ad_account_invitations i join public.ad_accounts a on a.id = i.ad_account_id
      where i.invitee_user_id = v_uid and i.status = 'pending' and i.expires_at > now()
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.ads_bootstrap() from public, anon;
grant execute on function public.ads_bootstrap() to authenticated;

create or replace function public.ads_permissions(p_role text)
returns jsonb language sql immutable
set search_path = pg_catalog, public
as $$
  select jsonb_object_agg(p, public.ads_role_allows(p_role, p))
  from unnest(array['account.manage', 'members.manage', 'campaigns.write', 'creatives.write',
                    'reports.read', 'billing.read', 'billing.write', 'audit.read']) p;
$$;
revoke all on function public.ads_permissions(text) from public, anon;
grant execute on function public.ads_permissions(text) to authenticated;

/** Overview dashboard: account, balances, campaign counts and 30-day totals. */
create or replace function public.ads_account_summary(p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.ads_require(p_account_id, 'account.read');
  v_a public.ad_accounts%rowtype;
  v_ledger jsonb := null;
  v_metrics jsonb := null;
begin
  select * into v_a from public.ad_accounts where id = p_account_id;

  if public.ads_role_allows(v_role, 'billing.read') then
    select jsonb_build_object(
      'available_cents', coalesce(l.available_cents, 0),
      'reserved_cents', coalesce(l.reserved_cents, 0),
      'spent_cents', coalesce(l.spent_cents, 0),
      'deposited_cents', coalesce(l.deposited_cents, 0),
      'spent_this_month_cents', coalesce((
        select sum(e.amount_cents) from public.ad_ledger_entries e
        where e.ad_account_id = p_account_id and e.entry_type = 'SPEND'
          and e.created_at >= date_trunc('month', now())), 0)
    ) into v_ledger
    from (select 1) one
    left join public.ad_ledger_accounts l on l.ad_account_id = p_account_id;
  end if;

  if public.ads_role_allows(v_role, 'reports.read') then
    select jsonb_build_object(
      'impressions', coalesce(sum(m.impressions), 0),
      'viewable_impressions', coalesce(sum(m.viewable_impressions), 0),
      'clicks', coalesce(sum(m.clicks), 0),
      'conversions', coalesce(sum(m.conversions), 0),
      'spend_cents', coalesce(sum(m.spend_cents), 0)
    ) into v_metrics
    from public.ad_daily_metrics m
    where m.ad_account_id = p_account_id and m.day >= current_date - 29;
  end if;

  return jsonb_build_object(
    'account', jsonb_build_object(
      'id', v_a.id, 'name', v_a.name, 'tier', v_a.tier, 'advertiser_type', v_a.advertiser_type,
      'verification_level', v_a.verification_level, 'currency', v_a.currency,
      'country_code', v_a.country_code, 'high_risk', public.ads_type_is_high_risk(v_a.advertiser_type),
      'business_page', (select jsonb_build_object('id', b.id, 'name', b.name) from public.business_profiles b where b.id = v_a.business_page_id)
    ),
    'role', v_role,
    'permissions', public.ads_permissions(v_role),
    'ledger', v_ledger,
    'metrics_30d', v_metrics,
    'campaign_counts', coalesce((
      select jsonb_object_agg(s.status, s.n) from (
        select c.status, count(*) n from public.ad_campaigns c where c.ad_account_id = p_account_id group by c.status
      ) s), '{}'::jsonb),
    'pending_verification', exists (select 1 from public.ad_advertiser_verifications v
                                    where v.ad_account_id = p_account_id and v.status = 'PENDING')
  );
end;
$$;
revoke all on function public.ads_account_summary(uuid) from public, anon;
grant execute on function public.ads_account_summary(uuid) to authenticated;

/** Daily series for charts. Bounded to 90 days; reads the rollup table only. */
create or replace function public.ads_account_timeseries(p_account_id uuid, p_days integer default 30)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 90);
begin
  perform public.ads_require(p_account_id, 'reports.read');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'day', d.day, 'impressions', coalesce(x.impressions, 0), 'clicks', coalesce(x.clicks, 0),
      'spend_cents', coalesce(x.spend_cents, 0), 'conversions', coalesce(x.conversions, 0)
    ) order by d.day)
    from generate_series(current_date - (v_days - 1), current_date, interval '1 day') as d(day)
    left join (
      select m.day, sum(m.impressions) impressions, sum(m.clicks) clicks,
             sum(m.spend_cents) spend_cents, sum(m.conversions) conversions
      from public.ad_daily_metrics m
      where m.ad_account_id = p_account_id and m.day >= current_date - (v_days - 1)
      group by m.day
    ) x on x.day = d.day::date
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.ads_account_timeseries(uuid, integer) from public, anon;
grant execute on function public.ads_account_timeseries(uuid, integer) to authenticated;

/**
 * Campaign list. The status filter is an allowlisted value and the sort order is fixed, so
 * nothing from the request is ever interpolated into SQL.
 */
create or replace function public.ads_list_campaigns(p_account_id uuid, p_status text default null, p_limit integer default 50, p_offset integer default 0)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := least(greatest(coalesce(p_offset, 0), 0), 10000);
begin
  perform public.ads_require(p_account_id, 'campaigns.read');
  if p_status is not null and p_status not in (
    'DRAFT', 'PENDING_PAYMENT', 'PENDING_REVIEW', 'APPROVED', 'ACTIVE', 'REJECTED', 'LIMITED', 'PAUSED', 'SUSPENDED', 'COMPLETED') then
    raise exception 'ads: invalid status filter' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(row_to_json(r)::jsonb order by r.updated_at desc)
      from (
        select c.id, c.name, c.objective, c.status, c.budget_type, c.budget_cents, c.currency,
               c.start_at, c.end_at, c.updated_at, c.review_note, c.version,
               b.total_budget_cents, b.reserved_cents, b.spent_cents,
               (select coalesce(sum(m.impressions), 0) from public.ad_daily_metrics m where m.campaign_id = c.id) as impressions,
               (select coalesce(sum(m.clicks), 0) from public.ad_daily_metrics m where m.campaign_id = c.id) as clicks,
               (select s.placements from public.ad_sets s where s.campaign_id = c.id order by s.created_at limit 1) as placements
        from public.ad_campaigns c
        left join public.ad_campaign_budgets b on b.campaign_id = c.id
        where c.ad_account_id = p_account_id and (p_status is null or c.status = p_status)
        order by c.updated_at desc
        limit v_limit offset v_offset
      ) r
    ), '[]'::jsonb),
    'limit', v_limit, 'offset', v_offset
  );
end;
$$;
revoke all on function public.ads_list_campaigns(uuid, text, integer, integer) from public, anon;
grant execute on function public.ads_list_campaigns(uuid, text, integer, integer) to authenticated;

create or replace function public.ads_get_campaign(p_account_id uuid, p_campaign_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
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
      'id', v_set.id, 'placements', v_set.placements, 'billing_event', v_set.billing_event,
      'bid_cents', v_set.bid_cents, 'frequency_cap_per_day', v_set.frequency_cap_per_day,
      'targeting', v_set.targeting) end,
    'creative_ids', coalesce((select jsonb_agg(u.creative_id order by u.created_at) from public.ad_units u where u.ad_set_id = v_set.id), '[]'::jsonb),
    'budget', (select jsonb_build_object('total_cents', b.total_budget_cents, 'reserved_cents', b.reserved_cents, 'spent_cents', b.spent_cents)
               from public.ad_campaign_budgets b where b.campaign_id = v_c.id),
    'metrics', (select jsonb_build_object(
                  'impressions', coalesce(sum(m.impressions), 0), 'clicks', coalesce(sum(m.clicks), 0),
                  'conversions', coalesce(sum(m.conversions), 0), 'spend_cents', coalesce(sum(m.spend_cents), 0))
                from public.ad_daily_metrics m where m.campaign_id = v_c.id)
  );
end;
$$;
revoke all on function public.ads_get_campaign(uuid, uuid) from public, anon;
grant execute on function public.ads_get_campaign(uuid, uuid) to authenticated;

create or replace function public.ads_list_creatives(p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_require(p_account_id, 'campaigns.read');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'format', c.format, 'headline', c.headline, 'primary_text', c.primary_text,
      'cta', c.cta, 'destination_url', c.destination_url, 'destination_host', c.destination_host,
      'review_status', c.review_status, 'review_note', c.review_note,
      'policy_review', c.policy_flags -> 'review', 'media_asset_id', c.media_asset_id,
      'media_key', m.media_key, 'width', m.width, 'height', m.height, 'updated_at', c.updated_at
    ) order by c.updated_at desc)
    from public.ad_creatives c left join public.ad_media_assets m on m.id = c.media_asset_id
    where c.ad_account_id = p_account_id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.ads_list_creatives(uuid) from public, anon;
grant execute on function public.ads_list_creatives(uuid) to authenticated;

create or replace function public.ads_list_members(p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_role text := public.ads_require(p_account_id, 'account.read');
begin
  return jsonb_build_object(
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'role', m.role, 'name', p.full_name, 'joined_at', m.created_at,
        'is_me', m.user_id = auth.uid()
      ) order by case m.role when 'OWNER' then 0 when 'ADMIN' then 1 else 2 end, p.full_name)
      from public.ad_account_members m left join public.profiles p on p.id = m.user_id
      where m.ad_account_id = p_account_id
    ), '[]'::jsonb),
    'invitations', case when public.ads_role_allows(v_role, 'members.manage') then coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'role', i.role, 'name', p.full_name, 'expires_at', i.expires_at) order by i.created_at desc)
      from public.ad_account_invitations i left join public.profiles p on p.id = i.invitee_user_id
      where i.ad_account_id = p_account_id and i.status = 'pending' and i.expires_at > now()
    ), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;
revoke all on function public.ads_list_members(uuid) from public, anon;
grant execute on function public.ads_list_members(uuid) to authenticated;

create or replace function public.ads_billing_overview(p_account_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_require(p_account_id, 'billing.read');
  return jsonb_build_object(
    'ledger', (select jsonb_build_object('available_cents', l.available_cents, 'reserved_cents', l.reserved_cents,
                                         'spent_cents', l.spent_cents, 'deposited_cents', l.deposited_cents, 'currency', l.currency)
               from public.ad_ledger_accounts l where l.ad_account_id = p_account_id),
    'entries', coalesce((
      select jsonb_agg(row_to_json(e)::jsonb order by e.id desc) from (
        select e.transaction_id, e.entry_type, e.amount_cents, e.currency, e.delta_available_cents,
               e.available_after_cents, e.reserved_after_cents, e.campaign_id, e.reason, e.created_at,
               (select c.name from public.ad_campaigns c where c.id = e.campaign_id) as campaign_name, e.id
        from public.ad_ledger_entries e where e.ad_account_id = p_account_id order by e.id desc limit 100
      ) e), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'amount_cents', p.amount_cents, 'refunded_cents', p.refunded_cents,
                                          'currency', p.currency, 'status', p.status, 'created_at', p.created_at,
                                          'completed_at', p.completed_at) order by p.created_at desc)
      from (select * from public.ad_payments p where p.ad_account_id = p_account_id order by p.created_at desc limit 25) p
    ), '[]'::jsonb),
    'limits', jsonb_build_object(
      'min_deposit_cents', public.ads_setting_int('billing.min_deposit_cents', 2000),
      'max_deposit_cents', public.ads_setting_int('billing.max_deposit_cents', 1000000))
  );
end;
$$;
revoke all on function public.ads_billing_overview(uuid) from public, anon;
grant execute on function public.ads_billing_overview(uuid) to authenticated;

create or replace function public.ads_list_audit(p_account_id uuid, p_limit integer default 100)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_require(p_account_id, 'audit.read');
  return coalesce((
    select jsonb_agg(jsonb_build_object('action', l.action, 'actor', p.full_name, 'actor_kind', l.actor_kind,
                                        'target_type', l.target_type, 'target_id', l.target_id,
                                        'metadata', l.metadata, 'created_at', l.created_at) order by l.id desc)
    from (select * from public.ad_audit_logs l where l.ad_account_id = p_account_id order by l.id desc
          limit least(greatest(coalesce(p_limit, 100), 1), 200)) l
    left join public.profiles p on p.id = l.actor_id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.ads_list_audit(uuid, integer) from public, anon;
grant execute on function public.ads_list_audit(uuid, integer) to authenticated;

/** Per-campaign report over a bounded date range, from the daily rollup. */
create or replace function public.ads_campaign_report(p_account_id uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_require(p_account_id, 'reports.read');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'ads: choose a date range of up to one year' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(row_to_json(r)::jsonb order by r.spend_cents desc, r.name)
    from (
      select c.id, c.name, c.status, c.objective,
             coalesce(sum(m.impressions), 0) impressions, coalesce(sum(m.viewable_impressions), 0) viewable_impressions,
             coalesce(sum(m.clicks), 0) clicks, coalesce(sum(m.conversions), 0) conversions,
             coalesce(sum(m.spend_cents), 0) spend_cents
      from public.ad_campaigns c
      left join public.ad_daily_metrics m on m.campaign_id = c.id and m.day between p_from and p_to
      where c.ad_account_id = p_account_id and c.status <> 'DRAFT'
      group by c.id, c.name, c.status, c.objective
    ) r
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.ads_campaign_report(uuid, date, date) from public, anon;
grant execute on function public.ads_campaign_report(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Staff administration
-- ---------------------------------------------------------------------------

create or replace function public.ads_admin_require(p_admin boolean)
returns void language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    raise exception 'ads: authentication required' using errcode = '42501';
  end if;
  if (p_admin and not public.ads_is_admin()) or (not p_admin and not public.ads_is_staff()) then
    raise exception 'ads: staff permission required' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.ads_admin_require(boolean) from public, anon, authenticated;

create or replace function public.ads_admin_queue()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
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
        'ad_set', (select jsonb_build_object('placements', s.placements, 'targeting', s.targeting,
                                             'billing_event', s.billing_event, 'bid_cents', s.bid_cents)
                   from public.ad_sets s where s.campaign_id = c.id order by s.created_at limit 1),
        'creatives', coalesce((
          select jsonb_agg(jsonb_build_object('id', cr.id, 'headline', cr.headline, 'primary_text', cr.primary_text,
                                              'cta', cr.cta, 'destination_url', cr.destination_url,
                                              'destination_host', cr.destination_host, 'media_key', m.media_key,
                                              'flags', cr.policy_flags))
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
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.ads_admin_queue() from public, anon;
grant execute on function public.ads_admin_queue() to authenticated;

/**
 * Campaign decision. APPROVED/LIMITED never follow from payment: this staff call is the only
 * path. Senior-flagged cases (guarantee claims, high-risk verticals) need an ads admin to
 * approve; any reviewer may reject. High-risk advertisers must be business-verified first.
 */
create or replace function public.ads_admin_review_campaign(p_campaign_id uuid, p_decision text, p_note text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_c public.ad_campaigns%rowtype;
  v_a public.ad_accounts%rowtype;
  v_case public.ad_moderation_cases%rowtype;
  v_next text;
  v_high_risk boolean;
  v_released bigint := 0;
begin
  perform public.ads_admin_require(false);
  if p_decision not in ('APPROVED', 'LIMITED', 'REJECTED') then
    raise exception 'ads: invalid decision' using errcode = '22023';
  end if;
  if p_decision = 'REJECTED' and char_length(btrim(coalesce(p_note, ''))) < 5 then
    raise exception 'ads: explain the rejection to the advertiser' using errcode = '22023';
  end if;
  if p_note is not null and char_length(p_note) > 2000 then
    raise exception 'ads: note is too long' using errcode = '22023';
  end if;

  select * into v_c from public.ad_campaigns where id = p_campaign_id for update;
  if v_c.id is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if v_c.status <> 'PENDING_REVIEW' then
    raise exception 'ads: this campaign is not waiting for review' using errcode = '22023';
  end if;
  select * into v_case from public.ad_moderation_cases k
  where k.campaign_id = v_c.id and k.status = 'OPEN' and k.kind = 'CAMPAIGN_REVIEW' for update;
  select * into v_a from public.ad_accounts where id = v_c.ad_account_id;

  if p_decision in ('APPROVED', 'LIMITED') then
    if coalesce(v_case.requires_senior, false) and not public.ads_is_admin() then
      raise exception 'ads: this campaign needs a senior reviewer to approve' using errcode = '42501';
    end if;
    if v_a.verification_level in ('RESTRICTED', 'SUSPENDED') then
      raise exception 'ads: the advertiser is restricted or suspended' using errcode = '22023';
    end if;
    v_high_risk := public.ads_type_is_high_risk(v_a.advertiser_type)
      or exists (select 1 from public.ad_sets s cross join jsonb_array_elements_text(coalesce(s.targeting -> 'contexts', '[]'::jsonb)) x
                 join public.ad_context_categories cc on cc.code = x
                 where s.campaign_id = v_c.id and cc.high_risk);
    if v_high_risk and v_a.verification_level not in ('BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED') then
      raise exception 'ads: high-risk advertising needs a business-verified advertiser' using errcode = '22023';
    end if;
    v_next := case
      when p_decision = 'LIMITED' then 'LIMITED'
      when v_c.start_at <= now() then 'ACTIVE'
      else 'APPROVED' end;
    update public.ad_campaigns set status = v_next, approved_at = now(), review_note = nullif(btrim(coalesce(p_note, '')), ''),
           version = version + 1, updated_at = now()
     where id = v_c.id;
    update public.ad_creatives cr set review_status = 'APPROVED', review_note = null
    from public.ad_sets s join public.ad_units u on u.ad_set_id = s.id
    where s.campaign_id = v_c.id and cr.id = u.creative_id;
  else
    v_released := public.ads_release_remaining(v_c.id, 'release:reject:' || v_c.id::text || ':' || v_c.version::text, 'Rejected in review');
    v_next := 'REJECTED';
    update public.ad_campaigns set status = 'REJECTED', review_note = btrim(p_note), version = version + 1, updated_at = now()
     where id = v_c.id;
    update public.ad_creatives cr set review_status = 'REJECTED', review_note = btrim(p_note)
    from public.ad_sets s join public.ad_units u on u.ad_set_id = s.id
    where s.campaign_id = v_c.id and cr.id = u.creative_id and cr.review_status <> 'APPROVED';
  end if;

  update public.ad_moderation_cases
     set status = 'RESOLVED', decision = p_decision, resolved_by = auth.uid(), resolved_at = now(), note = p_note
   where id = v_case.id;

  perform public.ads_audit('moderation.campaign_' || lower(p_decision), v_c.ad_account_id, 'ad_campaign', v_c.id,
    jsonb_build_object('status', v_next, 'released_cents', v_released), 'staff');
  return jsonb_build_object('status', v_next);
end;
$$;
revoke all on function public.ads_admin_review_campaign(uuid, text, text) from public, anon;
grant execute on function public.ads_admin_review_campaign(uuid, text, text) to authenticated;

create or replace function public.ads_admin_review_verification(p_verification_id uuid, p_approve boolean, p_note text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_v public.ad_advertiser_verifications%rowtype;
  v_tier text;
begin
  perform public.ads_admin_require(false);
  select * into v_v from public.ad_advertiser_verifications where id = p_verification_id for update;
  if v_v.id is null or v_v.status <> 'PENDING' then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  if p_approve and v_v.requested_level = 'ENTERPRISE_VERIFIED' and not public.ads_is_admin() then
    raise exception 'ads: enterprise verification needs an ads admin' using errcode = '42501';
  end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 5 then
    raise exception 'ads: explain the decision to the advertiser' using errcode = '22023';
  end if;

  update public.ad_advertiser_verifications
     set status = case when p_approve then 'APPROVED' else 'REJECTED' end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = v_v.id;

  if p_approve then
    v_tier := case v_v.requested_level when 'ENTERPRISE_VERIFIED' then 'enterprise' when 'BUSINESS_VERIFIED' then 'business' else null end;
    update public.ad_accounts a
       set verification_level = v_v.requested_level,
           -- Verification can raise a tier, never lower one.
           tier = case
             when v_tier = 'enterprise' then 'enterprise'
             when v_tier = 'business' and a.tier = 'basic' then 'business'
             else a.tier end,
           updated_at = now()
     where a.id = v_v.ad_account_id and a.verification_level not in ('RESTRICTED', 'SUSPENDED');
  end if;

  perform public.ads_audit(case when p_approve then 'verification.approved' else 'verification.rejected' end,
    v_v.ad_account_id, 'ad_advertiser_verification', v_v.id, jsonb_build_object('level', v_v.requested_level), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ads_admin_review_verification(uuid, boolean, text) from public, anon;
grant execute on function public.ads_admin_review_verification(uuid, boolean, text) to authenticated;

/**
 * Restrict, suspend or restore an advertiser (ads admin only). Suspension freezes every live
 * or in-review campaign as SUSPENDED and remembers where each one was; restoring puts reviews
 * back in review and everything else PAUSED, so nothing resumes spending without the
 * advertiser choosing to resume it.
 */
create or replace function public.ads_admin_set_account_level(p_account_id uuid, p_level text, p_note text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_prev text;
begin
  perform public.ads_admin_require(true);
  if p_level not in ('UNVERIFIED', 'BASIC_VERIFIED', 'BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED', 'RESTRICTED', 'SUSPENDED') then
    raise exception 'ads: invalid level' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) < 5 or char_length(p_note) > 2000 then
    raise exception 'ads: a reason is required' using errcode = '22023';
  end if;
  select a.verification_level into v_prev from public.ad_accounts a where a.id = p_account_id for update;
  if v_prev is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;

  update public.ad_accounts set verification_level = p_level, updated_at = now() where id = p_account_id;

  if p_level = 'SUSPENDED' and v_prev <> 'SUSPENDED' then
    update public.ad_campaigns
       set suspended_from_status = status, status = 'SUSPENDED', version = version + 1, updated_at = now()
     where ad_account_id = p_account_id and status in ('PENDING_REVIEW', 'APPROVED', 'ACTIVE', 'PAUSED', 'LIMITED');
  elsif v_prev = 'SUSPENDED' and p_level <> 'SUSPENDED' then
    update public.ad_campaigns
       set status = case when suspended_from_status = 'PENDING_REVIEW' then 'PENDING_REVIEW' else 'PAUSED' end,
           suspended_from_status = null, version = version + 1, updated_at = now()
     where ad_account_id = p_account_id and status = 'SUSPENDED' and suspended_from_status is not null;
  end if;

  perform public.ads_audit('account.level_changed', p_account_id, 'ad_account', p_account_id,
    jsonb_build_object('from', v_prev, 'to', p_level), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ads_admin_set_account_level(uuid, text, text) from public, anon;
grant execute on function public.ads_admin_set_account_level(uuid, text, text) to authenticated;

create or replace function public.ads_admin_set_tier(p_account_id uuid, p_tier text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_prev text;
begin
  perform public.ads_admin_require(true);
  if p_tier not in ('basic', 'business', 'enterprise') then
    raise exception 'ads: invalid tier' using errcode = '22023';
  end if;
  update public.ad_accounts a set tier = p_tier, updated_at = now()
  from (select tier from public.ad_accounts where id = p_account_id for update) prev
  where a.id = p_account_id
  returning prev.tier into v_prev;
  if v_prev is null then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  perform public.ads_audit('account.tier_changed', p_account_id, 'ad_account', p_account_id,
    jsonb_build_object('from', v_prev, 'to', p_tier), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ads_admin_set_tier(uuid, text) from public, anon;
grant execute on function public.ads_admin_set_tier(uuid, text) to authenticated;

/**
 * Staff money movements: CREDIT (goodwill/promotional), ADJUSTMENT (+/- correction) and REFUND
 * (unused balance returned to the advertiser outside the platform). Ads admin only, reason
 * required, idempotency key required so a double click cannot move money twice.
 */
create or replace function public.ads_admin_money(
  p_account_id uuid, p_type text, p_direction integer, p_amount_cents bigint, p_reason text, p_idempotency_key text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_post jsonb;
begin
  perform public.ads_admin_require(true);
  if p_type not in ('CREDIT', 'ADJUSTMENT', 'REFUND') then
    raise exception 'ads: invalid operation' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_amount_cents > 10000000 then
    raise exception 'ads: amount out of range' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 or char_length(p_reason) > 500 then
    raise exception 'ads: a reason is required' using errcode = '22023';
  end if;
  if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9_-]{16,64}$' then
    raise exception 'ads: invalid idempotency key' using errcode = '22023';
  end if;
  if not exists (select 1 from public.ad_accounts a where a.id = p_account_id) then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;

  v_post := public.ads_ledger_post(p_account_id, null, p_type, p_amount_cents, 'staff:' || p_idempotency_key,
    null, btrim(p_reason), case when p_type = 'ADJUSTMENT' then coalesce(p_direction, 1) else 1 end);
  if not (v_post ->> 'replayed')::boolean then
    perform public.ads_audit('billing.' || lower(p_type), p_account_id, 'ad_ledger_entry', (v_post ->> 'transaction_id')::uuid,
      jsonb_build_object('amount_cents', p_amount_cents, 'direction', coalesce(p_direction, 1)), 'staff');
  end if;
  return v_post;
end;
$$;
revoke all on function public.ads_admin_money(uuid, text, integer, bigint, text, text) from public, anon;
grant execute on function public.ads_admin_money(uuid, text, integer, bigint, text, text) to authenticated;

/** Updates an EXISTING setting, keeping its JSON type. Keys are never created from here. */
create or replace function public.ads_admin_update_setting(p_key text, p_value jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_prev jsonb;
begin
  perform public.ads_admin_require(true);
  select s.value into v_prev from public.ads_settings s where s.key = p_key for update;
  if v_prev is null then
    raise exception 'ads: unknown setting' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_value) is distinct from jsonb_typeof(v_prev) then
    raise exception 'ads: this setting has a different type' using errcode = '22023';
  end if;
  if jsonb_typeof(p_value) = 'number' and ((p_value #>> '{}')::numeric < 0 or (p_value #>> '{}')::numeric > 1000000000
                                           or (p_value #>> '{}')::numeric <> trunc((p_value #>> '{}')::numeric)) then
    raise exception 'ads: value out of range' using errcode = '22023';
  end if;
  update public.ads_settings set value = p_value, updated_by = auth.uid(), updated_at = now() where key = p_key;
  perform public.ads_audit('settings.updated', null, 'ads_setting', null,
    jsonb_build_object('key', p_key, 'from', v_prev, 'to', p_value), 'staff');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ads_admin_update_setting(text, jsonb) from public, anon;
grant execute on function public.ads_admin_update_setting(text, jsonb) to authenticated;

create or replace function public.ads_admin_settings()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_admin_require(false);
  return coalesce((select jsonb_agg(jsonb_build_object('key', s.key, 'value', s.value, 'description', s.description,
                                                       'updated_at', s.updated_at) order by s.key)
                   from public.ads_settings s), '[]'::jsonb);
end;
$$;
revoke all on function public.ads_admin_settings() from public, anon;
grant execute on function public.ads_admin_settings() to authenticated;

create or replace function public.ads_admin_block_domain(p_domain text, p_reason text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_domain text := lower(btrim(coalesce(p_domain, '')));
begin
  perform public.ads_admin_require(true);
  if v_domain !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' or char_length(v_domain) > 253 then
    raise exception 'ads: invalid domain' using errcode = '22023';
  end if;
  insert into public.ad_blocked_domains (domain, reason, added_by) values (v_domain, btrim(p_reason), auth.uid())
  on conflict (domain) do update set reason = excluded.reason;
  perform public.ads_audit('policy.domain_blocked', null, 'ad_blocked_domain', null, jsonb_build_object('domain', v_domain), 'staff');
  return jsonb_build_object('ok', true);
exception
  when check_violation then
    raise exception 'ads: a reason is required' using errcode = '22023';
end;
$$;
revoke all on function public.ads_admin_block_domain(text, text) from public, anon;
grant execute on function public.ads_admin_block_domain(text, text) to authenticated;

create or replace function public.ads_admin_search_accounts(p_query text, p_limit integer default 25)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_q text := btrim(coalesce(p_query, ''));
begin
  perform public.ads_admin_require(false);
  if char_length(v_q) > 120 then
    raise exception 'ads: query too long' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'name', a.name, 'advertiser_type', a.advertiser_type, 'tier', a.tier,
      'verification_level', a.verification_level, 'created_at', a.created_at,
      'available_cents', coalesce(l.available_cents, 0), 'reserved_cents', coalesce(l.reserved_cents, 0)
    ) order by a.created_at desc)
    from (select * from public.ad_accounts a
          where v_q = '' or a.name ilike '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%'
             or a.id::text = v_q
          order by a.created_at desc limit least(greatest(coalesce(p_limit, 25), 1), 100)) a
    left join public.ad_ledger_accounts l on l.ad_account_id = a.id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.ads_admin_search_accounts(text, integer) from public, anon;
grant execute on function public.ads_admin_search_accounts(text, integer) to authenticated;

create or replace function public.ads_admin_resolve_case(p_case_id uuid, p_note text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.ads_admin_require(false);
  update public.ad_moderation_cases
     set status = 'RESOLVED', decision = 'ACKNOWLEDGED', resolved_by = auth.uid(), resolved_at = now(),
         note = left(coalesce(note, '') || ' | ' || coalesce(p_note, ''), 2000)
   where id = p_case_id and status = 'OPEN' and kind = 'BILLING_REVIEW';
  if not found then
    raise exception 'ads: not found' using errcode = 'P0002';
  end if;
  perform public.ads_audit('moderation.case_resolved', null, 'ad_moderation_case', p_case_id, '{}'::jsonb, 'staff');
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.ads_admin_resolve_case(uuid, text) from public, anon;
grant execute on function public.ads_admin_resolve_case(uuid, text) to authenticated;

NOTIFY pgrst, 'reload schema';
