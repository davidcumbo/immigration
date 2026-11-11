-- Panfilo.ai for business only saw ACTIVE campaign counts, so DRAFT/COMPLETED catalogues
-- looked empty. Enrich overview + list campaigns and ads on linked accounts (same Ads RPCs).

create or replace function public.business_ads_overview(p_org_id uuid)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_month date := date_trunc('month', now())::date;
begin
  perform public.business_ads_require(p_org_id, 'ads.link');
  return jsonb_build_object(
    'accounts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'status', a.status, 'verification_level', a.verification_level,
        'currency', a.currency, 'tier', a.tier,
        'my_role', (select m.role from public.ad_account_members m where m.ad_account_id = a.id and m.user_id = auth.uid()),
        'active_campaigns', (select count(*)::int from public.ad_campaigns c where c.ad_account_id = a.id and c.status = 'ACTIVE'),
        'campaigns_total', (select count(*)::int from public.ad_campaigns c where c.ad_account_id = a.id),
        'campaigns_by_status', coalesce((
          select jsonb_object_agg(s.status, s.n)
          from (
            select c.status, count(*)::int as n
              from public.ad_campaigns c
             where c.ad_account_id = a.id
             group by c.status
          ) s
        ), '{}'::jsonb),
        'creatives_total', (select count(*)::int from public.ad_creatives cr where cr.ad_account_id = a.id),
        'ads_total', (select count(*)::int from public.ad_units u where u.ad_account_id = a.id),
        'spend_month_cents', coalesce((select sum(d.spend_cents) from public.ad_daily_metrics d
                                       where d.ad_account_id = a.id and d.day >= v_month), 0)
      ) order by a.name)
      from public.ad_accounts a
      where a.organization_id = p_org_id and a.status <> 'closed'), '[]'::jsonb),
    'linkable', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'currency', a.currency) order by a.name)
      from public.ad_accounts a
      join public.ad_account_members m on m.ad_account_id = a.id and m.user_id = auth.uid() and m.role = 'OWNER'
      where a.organization_id is null and a.status <> 'closed'), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.business_ads_overview(uuid) from public, anon;
grant execute on function public.business_ads_overview(uuid) to authenticated;

comment on function public.business_ads_overview(uuid) is
  'Business Ads glance: linked accounts with campaign/creative/ad totals (all statuses), spend, and linkable accounts.';

create or replace function public.business_ads_list_campaigns(
  p_org_id uuid,
  p_account_id uuid,
  p_status text default null
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'campaigns.read');
  begin
    return public.ads_list_campaigns(p_account_id, p_status, 50, 0);
  exception
    when others then
      if SQLERRM like 'ads:%' then
        raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
      end if;
      raise;
  end;
end;
$$;

revoke all on function public.business_ads_list_campaigns(uuid, uuid, text) from public, anon;
grant execute on function public.business_ads_list_campaigns(uuid, uuid, text) to authenticated;

comment on function public.business_ads_list_campaigns(uuid, uuid, text) is
  'Panfilo.ai for business: campaigns on a linked Ads account (optional status filter).';

create or replace function public.business_ads_list_ads(
  p_org_id uuid,
  p_account_id uuid
) returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.business_ads_assert_linked_writer(p_org_id, p_account_id, 'campaigns.read');
  begin
    return public.ads_list_ads(p_account_id);
  exception
    when others then
      if SQLERRM like 'ads:%' then
        raise exception 'business: %', btrim(substr(SQLERRM, 5, 300)) using errcode = SQLSTATE;
      end if;
      raise;
  end;
end;
$$;

revoke all on function public.business_ads_list_ads(uuid, uuid) from public, anon;
grant execute on function public.business_ads_list_ads(uuid, uuid) to authenticated;

comment on function public.business_ads_list_ads(uuid, uuid) is
  'Panfilo.ai for business: ads (creative-in-campaign units) on a linked Ads account.';
