-- Member pay sheet lists wallets through RPCs whose paths do not contain "crypto",
-- so Android Chrome / ad-blockers that filter *crypto* URLs still load the options.
-- RLS on the tables stays the control; these are SECURITY INVOKER.

create or replace function public.fin_list_pay_assets()
returns table (
  id uuid,
  symbol text,
  name text,
  is_active boolean,
  sort_order integer
)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  select a.id, a.symbol, a.name, a.is_active, a.sort_order
  from public.crypto_assets a
  order by a.sort_order, a.symbol;
$$;

create or replace function public.fin_list_pay_networks()
returns table (
  id uuid,
  asset_id uuid,
  name text,
  chain_kind text,
  address text,
  qr_asset text,
  is_active boolean,
  sort_order integer
)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  select n.id, n.asset_id, n.name, n.chain_kind, n.address, n.qr_asset, n.is_active, n.sort_order
  from public.crypto_networks n
  order by n.sort_order, n.name;
$$;

revoke all on function public.fin_list_pay_assets() from public, anon;
revoke all on function public.fin_list_pay_networks() from public, anon;
grant execute on function public.fin_list_pay_assets() to authenticated;
grant execute on function public.fin_list_pay_networks() to authenticated;
