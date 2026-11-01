-- RESTORE of the catalogue prices and currencies saved by scripts/ops/usd-catalogue.sql (DESIGN-FINAL 7.2).
--
-- Puts every saved pack and plan back to the price and currency it had when usd-catalogue.sql first ran, in ONE
-- transaction, and is idempotent (run twice, the second run changes nothing). Packs and plans created AFTER the
-- backup are not in it and are left alone. Nothing here touches a ledger: payments already made keep the currency they
-- were made in.
--
-- Run only with the owner's go. REHEARSE first by changing the last line from `commit;` to `rollback;`.
-- The backup table is NOT dropped here: drop it by hand only after the owner confirms the USD step is final:
--     drop table public.ops_catalogue_backup_20261101;
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.ops_catalogue_backup_20261101') is null then
    raise exception 'nothing to restore: public.ops_catalogue_backup_20261101 does not exist (usd-catalogue.sql never ran, or the backup was dropped)';
  end if;
  if not exists (select 1 from public.ops_catalogue_backup_20261101) then
    raise exception 'the backup table is empty: refusing to restore from nothing';
  end if;
end $$;

update public.ai_credit_packages p
   set price_cents = b.price::integer, currency = b.currency, updated_at = now()
  from public.ops_catalogue_backup_20261101 b
 where b.kind = 'pack' and b.id = p.id
   and (p.price_cents, p.currency) is distinct from (b.price::integer, b.currency);
update public.ai_plans p
   set price_amount = b.price, currency = b.currency, updated_at = now()
  from public.ops_catalogue_backup_20261101 b
 where b.kind = 'plan' and b.id = p.id
   and (p.price_amount, p.currency) is distinct from (b.price, b.currency);

-- Post-condition: every saved row that still exists has exactly its saved price and currency again.
do $$
begin
  if exists (select 1 from public.ops_catalogue_backup_20261101 b join public.ai_credit_packages p on b.kind = 'pack' and b.id = p.id
              where (p.price_cents, p.currency) is distinct from (b.price::integer, b.currency))
     or exists (select 1 from public.ops_catalogue_backup_20261101 b join public.ai_plans p on b.kind = 'plan' and b.id = p.id
                 where (p.price_amount, p.currency) is distinct from (b.price, b.currency)) then
    raise exception 'a saved price or currency was not restored';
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
