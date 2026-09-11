-- The digital wallet gets its own hardened surface, and loses the one path that
-- let a signed-in user mint currency for themselves.
--
-- Three changes, in order of how much they matter:
--
-- 1. claim_free_coins() is taken out of reach. It credited +250 to the caller's
--    own wallet, guarded only by a once-per-user flag. The owner asked for the
--    free-coin system to be removed, and a money-minting RPC callable by every
--    authenticated user is exactly what a wallet should not have. EXECUTE is
--    revoked rather than the function dropped, so this is reversible and no
--    historical `free_coins_claimed_at` value is destroyed.
--
-- 2. Write grants on market_wallets are revoked. RLS already blocks these --
--    verified behaviourally: an UPDATE of one's own balance as `authenticated`
--    affects 0 rows, because the table has a SELECT policy and no other. But
--    the grants were still present, so a single future "add an UPDATE policy
--    for convenience" would open a direct balance write from the browser. The
--    grants are the second lock.
--
--    Safe to narrow: the only client write anywhere was MarketPage's fallback
--    `insert({ id, balance: 750 })`, which RLS already rejected (wallets are
--    really created by the handle_new_profile_wallet trigger) and which is
--    deleted in the same change. Reads are untouched.
--
-- 3. wallet_overview() serves the new page in one round trip, deriving the
--    holder from auth.uid() so there is no id for a caller to tamper with.

revoke execute on function public.claim_free_coins() from public, anon, authenticated;

-- A new wallet opens empty. It used to be created with 750.00 already in it, so
-- every account began holding currency nobody earned or paid for. Per the
-- owner: a wallet has no starting balance.
--
-- This governs wallets created from now on. Balances already sitting in
-- existing wallets are deliberately NOT rewritten here -- that is real holder
-- state, and zeroing it is a separate decision for the owner to make
-- explicitly, not a side effect of changing a default.
-- The column default is the other half of this: fixing only the trigger would
-- still hand 750.00 to any INSERT that omits the balance.
alter table public.market_wallets alter column balance set default 0;

create or replace function public.handle_new_profile_wallet()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $$
begin
  insert into public.market_wallets (id, balance)
  values (new.id, 0)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke insert, update, delete, truncate, references, trigger
  on public.market_wallets from anon, authenticated;

-- Balance plus movement history, scoped to the caller. Movements come from
-- market_purchases, which is the only record of value changing hands: a row is
-- an outflow for its buyer and an inflow for its seller.
create or replace function public.wallet_overview(p_limit int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
declare
  v_user uuid := auth.uid();
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 100);
begin
  if v_user is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'balance', coalesce((select w.balance from public.market_wallets w where w.id = v_user), 0),
    'total_earned', coalesce((select w.total_earned from public.market_wallets w where w.id = v_user), 0),
    'total_spent', coalesce((select w.total_spent from public.market_wallets w where w.id = v_user), 0),
    'movements', coalesce((
      select jsonb_agg(row_to_json(m)) from (
        select
          p.id,
          p.item_name,
          p.price_paid,
          p.created_at,
          p.status,
          case when p.buyer_id = v_user then 'out' else 'in' end as direction,
          case when p.buyer_id = v_user then other_seller.full_name else other_buyer.full_name end as counterparty
        from public.market_purchases p
        left join public.profiles other_seller on other_seller.id = p.seller_id
        left join public.profiles other_buyer on other_buyer.id = p.buyer_id
        where p.buyer_id = v_user or p.seller_id = v_user
        order by p.created_at desc
        limit v_limit
      ) m
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.wallet_overview(int) from public, anon;
grant execute on function public.wallet_overview(int) to authenticated;
