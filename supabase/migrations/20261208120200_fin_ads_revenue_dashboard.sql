-- Staff financial dashboard: prepaid ads delivery revenue (ad_ledger_entries SPEND only).
-- Source of truth is the append-only ledger — not campaign rollups or advertiser deposits.

create or replace function public.fin_ads_spend_usd(
  p_amount_cents bigint,
  p_currency text,
  p_at timestamptz
)
returns numeric
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_amount_cents is null or p_amount_cents <= 0 then
    return 0;
  end if;
  return (p_amount_cents::numeric / 100.0) * public.fin_usd_rate(p_currency, p_at);
end;
$$;

revoke all on function public.fin_ads_spend_usd(bigint, text, timestamptz) from public, anon, authenticated;

create or replace function public.fin_ads_revenue_summary(
  p_from timestamptz default null,
  p_to timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_today timestamptz := date_trunc('day', now());
  v_week timestamptz := date_trunc('week', now());
  v_month timestamptz := date_trunc('month', now());
begin
  if not (select public.fin_can_view()) then
    raise exception 'Financial staff only' using errcode = '42501';
  end if;

  return (
    with spend as (
      select
        e.created_at,
        e.ad_account_id,
        e.campaign_id,
        public.fin_ads_spend_usd(e.amount_cents, e.currency, e.created_at) as spend_usd
      from public.ad_ledger_entries e
      where e.entry_type = 'SPEND'
    )
    select jsonb_build_object(
      'spend_count', count(*) filter (where (p_from is null or s.created_at >= p_from) and (p_to is null or s.created_at <= p_to)),
      'spend_usd', coalesce(sum(s.spend_usd) filter (where (p_from is null or s.created_at >= p_from) and (p_to is null or s.created_at <= p_to)), 0),
      'daily_usd', coalesce(sum(s.spend_usd) filter (where s.created_at >= v_today), 0),
      'weekly_usd', coalesce(sum(s.spend_usd) filter (where s.created_at >= v_week), 0),
      'monthly_usd', coalesce(sum(s.spend_usd) filter (where s.created_at >= v_month), 0),
      'total_usd', coalesce(sum(s.spend_usd), 0),
      'account_count', count(distinct s.ad_account_id) filter (where (p_from is null or s.created_at >= p_from) and (p_to is null or s.created_at <= p_to)),
      'campaign_count', count(distinct s.campaign_id) filter (
        where s.campaign_id is not null
          and (p_from is null or s.created_at >= p_from)
          and (p_to is null or s.created_at <= p_to)
      )
    )
    from spend s
  );
end;
$$;

revoke all on function public.fin_ads_revenue_summary(timestamptz, timestamptz) from public, anon;
grant execute on function public.fin_ads_revenue_summary(timestamptz, timestamptz) to authenticated;

create or replace function public.fin_ads_revenue_timeseries(
  p_from timestamptz,
  p_to timestamptz,
  p_bucket text default 'day'
)
returns table (
  bucket timestamptz,
  spend_usd numeric,
  spend_count bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not (select public.fin_can_view()) then
    raise exception 'Financial staff only' using errcode = '42501';
  end if;
  if p_bucket not in ('hour', 'day', 'week', 'month') then
    raise exception 'Invalid bucket' using errcode = '22023';
  end if;

  return query
  select
    date_trunc(p_bucket, e.created_at) as bucket,
    coalesce(sum(public.fin_ads_spend_usd(e.amount_cents, e.currency, e.created_at)), 0),
    count(*)::bigint
  from public.ad_ledger_entries e
  where e.entry_type = 'SPEND'
    and e.created_at >= p_from
    and e.created_at <= p_to
  group by date_trunc(p_bucket, e.created_at)
  order by 1;
end;
$$;

revoke all on function public.fin_ads_revenue_timeseries(timestamptz, timestamptz, text) from public, anon;
grant execute on function public.fin_ads_revenue_timeseries(timestamptz, timestamptz, text) to authenticated;