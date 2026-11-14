-- Crypto wallets the member can pay to. Card and bank transfer stay as they are.
--
-- A replaced address is theft, so writes are not table grants:
--   * RLS is on, and authenticated may only SELECT
--   * inactive rows are finance-only
--   * every change re-checks fin_can_manage() and a dedicated security code
--   * five failures in 15 minutes lock the code
--   * the address must match the chain's exact charset
--   * the QR is a key of a picture shipped in the app, never a URL
-- Showing an address does not credit anyone. Staff still confirm the transfer.

create table if not exists public.crypto_assets (
  id uuid primary key default gen_random_uuid(),
  symbol text not null unique check (symbol ~ '^[A-Z0-9]{2,12}$'),
  name text not null check (char_length(name) between 2 and 40 and name !~ '[[:cntrl:]]'),
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

create table if not exists public.crypto_networks (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.crypto_assets(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 64 and name !~ '[[:cntrl:]]'),
  chain_kind text not null check (chain_kind in ('evm', 'solana', 'sui', 'tron')),
  address text not null check (char_length(address) between 26 and 128),
  qr_asset text check (qr_asset in (
    'usdt-bep20', 'usdt-arbitrum', 'usdt-solana', 'usdt-trc20', 'usdt-erc20',
    'usdc-base', 'usdc-erc20', 'usdc-sonic', 'usdc-bep20', 'usdc-arbitrum', 'usdc-solana', 'usdc-sui', 'usdc-polygon'
  )),
  is_active boolean not null default true,
  sort_order integer not null default 100,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  unique (asset_id, name)
);

alter table public.crypto_assets enable row level security;
alter table public.crypto_networks enable row level security;
revoke all on public.crypto_assets from anon, authenticated;
revoke all on public.crypto_networks from anon, authenticated;
grant select on public.crypto_assets to authenticated;
grant select on public.crypto_networks to authenticated;

drop policy if exists crypto_assets_select on public.crypto_assets;
create policy crypto_assets_select
  on public.crypto_assets for select to authenticated
  using (is_active or (select public.fin_can_view()));

drop policy if exists crypto_networks_select on public.crypto_networks;
create policy crypto_networks_select
  on public.crypto_networks for select to authenticated
  using (is_active or (select public.fin_can_view()));

create index if not exists crypto_networks_asset_idx
  on public.crypto_networks (asset_id, sort_order) where is_active;

create or replace function public.fin_crypto_address_ok(p_kind text, p_address text)
returns boolean
language sql
immutable
as $$
  select case p_kind
    when 'evm' then p_address ~ '^0x[0-9a-fA-F]{40}$'
    when 'solana' then p_address ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'
    when 'sui' then p_address ~ '^0x[0-9a-fA-F]{64}$'
    when 'tron' then p_address ~ '^T[1-9A-HJ-NP-Za-km-z]{33}$'
    else false
  end
$$;

revoke all on function public.fin_crypto_address_ok(text, text) from public, anon, authenticated;

-- null means the code was accepted. Otherwise the jsonb is the refusal to return.
create or replace function public.fin_crypto_authorize(p_security_code text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_failures integer;
begin
  if not (select public.fin_can_manage()) then
    raise exception 'Financial manager only' using errcode = '42501';
  end if;

  select count(*) into v_failures
  from public.platform_security_attempts
  where key = 'financial_crypto' and not succeeded and created_at > now() - interval '15 minutes';
  if v_failures >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'locked', 'failures', v_failures);
  end if;

  select code_hash into v_hash from public.platform_security_codes where key = 'financial_crypto';
  if v_hash is null then
    return jsonb_build_object('ok', false, 'reason', 'no_code');
  end if;
  if p_security_code is null or v_hash <> extensions.crypt(p_security_code, v_hash) then
    insert into public.platform_security_attempts (key, user_id, succeeded)
    values ('financial_crypto', v_uid, false);
    return jsonb_build_object('ok', false, 'reason', 'invalid_code', 'failures', v_failures + 1);
  end if;
  insert into public.platform_security_attempts (key, user_id, succeeded)
  values ('financial_crypto', v_uid, true);
  return null;
end;
$$;

revoke all on function public.fin_crypto_authorize(text) from public, anon, authenticated;

create or replace function public.fin_upsert_crypto_asset(
  p_id uuid,
  p_symbol text,
  p_name text,
  p_security_code text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_denied jsonb;
  v_symbol text := upper(btrim(p_symbol));
  v_name text := btrim(p_name);
  v_id uuid;
begin
  v_denied := public.fin_crypto_authorize(p_security_code);
  if v_denied is not null then
    return v_denied;
  end if;
  if v_symbol !~ '^[A-Z0-9]{2,12}$' or v_name is null or char_length(v_name) < 2 or char_length(v_name) > 40 or v_name ~ '[[:cntrl:]]' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_asset');
  end if;

  if p_id is null then
    insert into public.crypto_assets (symbol, name, created_by, updated_by)
    values (v_symbol, v_name, v_uid, v_uid)
    returning id into v_id;
    perform public.fin_audit('crypto_asset_added', 'crypto_asset', v_id, jsonb_build_object('symbol', v_symbol));
  else
    update public.crypto_assets
    set symbol = v_symbol, name = v_name, updated_at = now(), updated_by = v_uid
    where id = p_id
    returning id into v_id;
    if v_id is null then
      return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    perform public.fin_audit('crypto_asset_edited', 'crypto_asset', v_id, jsonb_build_object('symbol', v_symbol));
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'duplicate');
end;
$$;

revoke all on function public.fin_upsert_crypto_asset(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.fin_upsert_crypto_asset(uuid, text, text, text) to authenticated;

create or replace function public.fin_set_crypto_asset_active(
  p_id uuid,
  p_active boolean,
  p_security_code text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_denied jsonb;
begin
  v_denied := public.fin_crypto_authorize(p_security_code);
  if v_denied is not null then
    return v_denied;
  end if;
  update public.crypto_assets
  set is_active = p_active, updated_at = now(), updated_by = auth.uid()
  where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  perform public.fin_audit(
    case when p_active then 'crypto_asset_activated' else 'crypto_asset_deactivated' end,
    'crypto_asset', p_id, '{}'::jsonb
  );
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.fin_set_crypto_asset_active(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.fin_set_crypto_asset_active(uuid, boolean, text) to authenticated;

create or replace function public.fin_upsert_crypto_network(
  p_id uuid,
  p_asset_id uuid,
  p_name text,
  p_chain_kind text,
  p_address text,
  p_qr_asset text,
  p_security_code text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := auth.uid();
  v_denied jsonb;
  v_name text := btrim(p_name);
  v_address text := btrim(p_address);
  v_qr text := nullif(btrim(coalesce(p_qr_asset, '')), '');
  v_old text;
  v_id uuid;
begin
  v_denied := public.fin_crypto_authorize(p_security_code);
  if v_denied is not null then
    return v_denied;
  end if;
  if not exists (select 1 from public.crypto_assets where id = p_asset_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 64 or v_name ~ '[[:cntrl:]]' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_network');
  end if;
  if p_chain_kind not in ('evm', 'solana', 'sui', 'tron') or not public.fin_crypto_address_ok(p_chain_kind, v_address) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_address');
  end if;
  if v_qr is not null and v_qr not in (
    'usdt-bep20', 'usdt-arbitrum', 'usdt-solana', 'usdt-trc20', 'usdt-erc20',
    'usdc-base', 'usdc-erc20', 'usdc-sonic', 'usdc-bep20', 'usdc-arbitrum', 'usdc-solana', 'usdc-sui', 'usdc-polygon'
  ) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_qr');
  end if;

  if p_id is null then
    insert into public.crypto_networks (asset_id, name, chain_kind, address, qr_asset, created_by, updated_by)
    values (p_asset_id, v_name, p_chain_kind, v_address, v_qr, v_uid, v_uid)
    returning id into v_id;
    perform public.fin_audit('crypto_network_added', 'crypto_network', v_id,
      jsonb_build_object('name', v_name, 'chain', p_chain_kind, 'address', v_address, 'qr_asset', v_qr));
  else
    select address into v_old from public.crypto_networks where id = p_id;
    update public.crypto_networks
    set asset_id = p_asset_id, name = v_name, chain_kind = p_chain_kind, address = v_address, qr_asset = v_qr,
        updated_at = now(), updated_by = v_uid
    where id = p_id
    returning id into v_id;
    if v_id is null then
      return jsonb_build_object('ok', false, 'reason', 'not_found');
    end if;
    perform public.fin_audit('crypto_network_edited', 'crypto_network', v_id,
      jsonb_build_object('name', v_name, 'chain', p_chain_kind, 'old_address', v_old, 'address', v_address, 'qr_asset', v_qr));
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'reason', 'duplicate');
end;
$$;

revoke all on function public.fin_upsert_crypto_network(uuid, uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.fin_upsert_crypto_network(uuid, uuid, text, text, text, text, text) to authenticated;

create or replace function public.fin_set_crypto_network_active(
  p_id uuid,
  p_active boolean,
  p_security_code text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_denied jsonb;
begin
  v_denied := public.fin_crypto_authorize(p_security_code);
  if v_denied is not null then
    return v_denied;
  end if;
  update public.crypto_networks
  set is_active = p_active, updated_at = now(), updated_by = auth.uid()
  where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  perform public.fin_audit(
    case when p_active then 'crypto_network_activated' else 'crypto_network_deactivated' end,
    'crypto_network', p_id, '{}'::jsonb
  );
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.fin_set_crypto_network_active(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.fin_set_crypto_network_active(uuid, boolean, text) to authenticated;

insert into public.crypto_assets (id, symbol, name, sort_order)
values
  ('a1b2c3d4-0001-4000-8000-000000000001', 'USDT', 'USDT', 10),
  ('a1b2c3d4-0001-4000-8000-000000000002', 'USDC', 'USDC', 20)
on conflict (symbol) do nothing;

insert into public.crypto_networks (asset_id, name, chain_kind, address, qr_asset, sort_order)
select a.id, n.name, n.chain_kind, n.address, n.qr_asset, n.sort_order
from public.crypto_assets a
join (values
  ('BNB Smart Chain (BEP-20)', 'evm', '0xf90f4e7F2975B4f7b00A4C372e22496F46eC23Cb', 'usdt-bep20', 10),
  ('Arbitrum One', 'evm', '0xf90f4e7F2975B4f7b00A4C372e22496F46eC23Cb', 'usdt-arbitrum', 20),
  ('Solana', 'solana', 'AY75D8P4YjxRntCLFwKYrxPhhN2D5q7PVhYSKBT1t4Lr', 'usdt-solana', 30),
  ('Tron (TRC-20)', 'tron', 'TWmNB8FnVyyWVjUSxkog3ug7HEMyumkkoa', 'usdt-trc20', 40),
  ('Ethereum (ERC-20)', 'evm', '0xf90f4e7F2975B4f7b00A4C372e22496F46eC23Cb', 'usdt-erc20', 50)
) as n(name, chain_kind, address, qr_asset, sort_order) on true
where a.symbol = 'USDT'
on conflict (asset_id, name) do nothing;

insert into public.crypto_networks (asset_id, name, chain_kind, address, qr_asset, sort_order)
select a.id, n.name, n.chain_kind, n.address, n.qr_asset, n.sort_order
from public.crypto_assets a
join (values
  ('Base', 'evm', '0xf90f4e7F2975B4f7b00A4C372e22496F46eC23Cb', 'usdc-base', 10),
  ('Ethereum (ERC-20)', 'evm', '0xf90f4e7F2975B4f7b00A4C372e22496F46eC23Cb', 'usdc-erc20', 20),
  ('Sonic Network', 'evm', '0xf90f4e7F2975B4f7b00A4C372e22496F46eC23Cb', 'usdc-sonic', 30),
  ('Arbitrum One', 'evm', '0xf90f4e7F2975B4f7b00A4C372e22496F46eC23Cb', 'usdc-arbitrum', 40),
  ('BNB Smart Chain (BEP-20)', 'evm', '0xf90f4e7F2975B4f7b00A4C372e22496F46eC23Cb', 'usdc-bep20', 50),
  ('Solana', 'solana', 'AY75D8P4YjxRntCLFwKYrxPhhN2D5q7PVhYSKBT1t4Lr', 'usdc-solana', 60),
  ('Sui', 'sui', '0x3531397dc64b891fe2afa7574d9594ef81e60bcb2ae195b78ec39e10e4ecd98b', 'usdc-sui', 70),
  ('Polygon POS', 'evm', '0x34e9a833200b6b51c0ded54bcf59b467bd26c80d', 'usdc-polygon', 80)
) as n(name, chain_kind, address, qr_asset, sort_order) on true
where a.symbol = 'USDC'
on conflict (asset_id, name) do nothing;
