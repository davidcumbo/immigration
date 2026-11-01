-- GO-LIVE DATA STEP: the catalogue moves to USD (requirement 7, DESIGN-FINAL 7.2).
--
-- Cards are charged in USD only (HandyPay documents nothing else), so for card AND bank transfer to show one price the
-- credit packs and the two plans must be priced in USD. Today every pack is 'eur' and both plans are 'EUR'.
--
-- THIS FILE INVENTS NOTHING. The numbers are the owner's business decision (the same digits in USD earn about 8 percent
-- less per sale than today's euros; HandyPay's fee is 4.9 percent + US$0.40, about 18 percent of a US$3 pack). The two
-- INPUT blocks below are placeholders and ship EMPTY: with them empty the first check raises and nothing changes, so
-- running the file as it stands is harmless. Fill them in with the owner's approved table, and only then run it.
--
-- How to run (an engineer, with the owner's price table and the owner's go; never before):
--   1. fill in INPUT 1 and INPUT 2;
--   2. REHEARSE: run the whole file with the last line changed from `commit;` to `rollback;`, read the table it prints
--      (the reviewer reads it before COMMIT), and check the numbers with the owner;
--   3. run it for real with `commit;`.
-- It is ONE transaction and it is idempotent: run again with the same table it changes nothing (the backup of the
-- original prices is made once and never overwritten). To put the old prices back: scripts/ops/usd-catalogue-restore.sql.
--
-- Effects to tell the owner: pending manual pack requests store only the credits, so staff must honour the price quoted
-- in the chat; manual subscribers renew manually at the new USD price; the Ads staff credits and every ledger row stay
-- EUR forever (nothing here touches a ledger).
begin;
set local lock_timeout = '5s';

-- 0. The old values are saved first, in a table nobody can read through the API. The first run's copy is the restore
--    point: a repeat run keeps it (on conflict do nothing) instead of overwriting the EUR originals with USD figures.
create table if not exists public.ops_catalogue_backup_20261101 (
  kind text not null check (kind in ('pack', 'plan')),
  id uuid not null,
  price numeric not null,
  currency text not null,
  saved_at timestamptz not null default now(),
  primary key (kind, id)
);
alter table public.ops_catalogue_backup_20261101 enable row level security;
revoke all on public.ops_catalogue_backup_20261101 from public, anon, authenticated, service_role;
insert into public.ops_catalogue_backup_20261101 (kind, id, price, currency)
select 'pack', id, price_cents::numeric, currency from public.ai_credit_packages
union all
select 'plan', id, price_amount, currency from public.ai_plans
on conflict (kind, id) do nothing;

-- 1. The owner's table. Packs are joined by sort_order (unique among the active ones), plans by code: never by a name
--    that staff can edit.
create temp table usd_packs (sort_order integer primary key, price_cents integer not null check (price_cents > 0)) on commit drop;
create temp table usd_plans (code text primary key, price_amount numeric(20, 4) not null check (price_amount > 0)) on commit drop;

-- INPUT 1 of 2: the owner's USD price of EVERY ACTIVE pack, in cents, by sort_order. One row per active pack; the script
-- refuses to run with fewer or more. Uncomment and fill in (never copy the euro digits without the owner saying so):
-- insert into usd_packs (sort_order, price_cents) values
--   (<sort_order of the pack>, <USD price in cents>),
--   (<sort_order of the pack>, <USD price in cents>);

-- INPUT 2 of 2: the owner's USD price of every active paid plan, in dollars, by code (today: passaporte and visa):
-- insert into usd_plans (code, price_amount) values
--   ('passaporte', <USD price per month>),
--   ('visa', <USD price per quarter>);

do $$
declare
  -- Set to true only when the owner has approved, in writing, a pack price more than 40 percent away from the old digits.
  v_relax_price_bounds constant boolean := false;
begin
  if (select count(*) from usd_packs) <> (select count(*) from public.ai_credit_packages where is_active) then
    raise exception 'pack table does not match the catalogue: % row(s) given, % active pack(s)',
      (select count(*) from usd_packs), (select count(*) from public.ai_credit_packages where is_active);
  end if;
  if (select count(*) from usd_plans) <> (select count(*) from public.ai_plans where is_active and not is_default) then
    raise exception 'plan table does not match the catalogue: % row(s) given, % active paid plan(s)',
      (select count(*) from usd_plans), (select count(*) from public.ai_plans where is_active and not is_default);
  end if;
  if exists (select 1 from public.ai_credit_packages where is_active group by sort_order having count(*) > 1) then
    raise exception 'sort_order is not unique among active packs';
  end if;
  if exists (select 1 from usd_packs u where not exists (select 1 from public.ai_credit_packages p where p.is_active and p.sort_order = u.sort_order)) then
    raise exception 'a pack row names a sort_order that is not an active pack';
  end if;
  if exists (select 1 from usd_plans u where not exists (select 1 from public.ai_plans p where p.is_active and not p.is_default and p.code = u.code)) then
    raise exception 'a plan row names a code that is not an active paid plan';
  end if;
  if not v_relax_price_bounds and exists (
       select 1 from public.ai_credit_packages p join usd_packs u on u.sort_order = p.sort_order
        where p.is_active and u.price_cents not between p.price_cents * 0.6 and p.price_cents * 1.4) then
    raise exception 'a pack price is more than 40 percent away from the old digits: confirm with the owner and relax this check explicitly';
  end if;
  if not exists (select 1 from public.financial_currencies where upper(code) = 'USD') then
    raise exception 'USD is not in financial_currencies: the plans reference it';
  end if;
  if not exists (select 1 from public.bank_accounts where upper(currency) = 'USD' and is_active) then
    raise exception 'no active USD bank account: manual members would be told to pay a EUR account (record the exchange rule, then remove this check)';
  end if;
end $$;

update public.ai_credit_packages p
   set price_cents = u.price_cents, currency = 'usd', updated_at = now()
  from usd_packs u
 where p.sort_order = u.sort_order and p.is_active;
update public.ai_plans p
   set price_amount = u.price_amount, currency = 'USD', updated_at = now()
  from usd_plans u
 where p.code = u.code;

-- Post-conditions: nothing active kept another currency.
do $$
begin
  if exists (select 1 from public.ai_credit_packages where is_active and currency <> 'usd') then
    raise exception 'a pack kept another currency';
  end if;
  if exists (select 1 from public.ai_plans where is_active and not is_default and currency <> 'USD') then
    raise exception 'a plan kept another currency';
  end if;
end $$;

-- The reviewer reads these before COMMIT.
select 'pack' as kind, sort_order::text as ref, name, credits_amount::text as credits, price_cents::text as price, currency
  from public.ai_credit_packages where is_active
union all
select 'plan', code, name, billing_interval, price_amount::text, currency
  from public.ai_plans where is_active and not is_default
order by 1, 2;
commit;
