-- Fixes a gap found in behavioral testing: financial_charge_status collapsed
-- "paid then fully refunded" into the same 'pending' bucket as "never paid at
-- all" (both have net paid_usd = 0). §19/§21 require payment verified and
-- payment refunded to be distinguishable states on the dashboard — a refunded
-- charge must not look like it's still awaiting collection. Adds a separate
-- gross-paid figure (before netting refunds) to tell the two apart.

create or replace view public.financial_charge_status
with (security_invoker = true) as
select
  c.id as charge_id,
  c.period_id,
  c.category_id,
  c.currency,
  c.amount_original,
  c.amount_usd,
  c.subject_user_id,
  c.business_id,
  c.employee_id,
  c.entity_type,
  c.entity_id,
  c.occurred_at,
  coalesce(s.net_paid_usd, 0) as paid_usd,
  coalesce(s.net_paid_original, 0) as paid_original,
  coalesce(s.gross_paid_usd, 0) as gross_paid_usd,
  coalesce(r.reversed_usd, 0) as reversed_usd,
  case
    when coalesce(r.reversed_usd, 0) > 0 then 'reversed'
    when coalesce(s.gross_paid_usd, 0) > 0 and coalesce(s.net_paid_usd, 0) <= 0 then 'refunded'
    when coalesce(s.net_paid_usd, 0) >= c.amount_usd and c.amount_usd > 0 then 'confirmed'
    when coalesce(s.net_paid_usd, 0) > 0 then 'partial'
    else 'pending'
  end as settlement_status,
  greatest(c.amount_usd - coalesce(s.net_paid_usd, 0) - coalesce(r.reversed_usd, 0), 0) as outstanding_usd
from public.financial_transactions c
left join lateral (
  select
    sum(p.amount_usd * p.direction) as net_paid_usd,
    sum(p.amount_original * p.direction) as net_paid_original,
    sum(p.amount_usd) filter (where p.kind = 'payment') as gross_paid_usd
  from public.financial_transactions p
  where p.settles_transaction_id = c.id and p.kind in ('payment', 'refund')
) s on true
left join lateral (
  select sum(v.amount_usd) as reversed_usd
  from public.financial_transactions v
  where v.reverses_transaction_id = c.id and v.kind = 'reversal'
) r on true
where c.kind = 'charge';

revoke all on public.financial_charge_status from anon, authenticated;
grant select on public.financial_charge_status to authenticated;
