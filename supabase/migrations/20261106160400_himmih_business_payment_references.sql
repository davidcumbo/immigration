-- HIMMIH Business — its transfer references join the platform-wide registry.
--
-- Business already hands out HB- (plans, 20261106160000) and HC- (Panfilo.ai credits, 20261106160100)
-- references. From here each one is claimed in public.payment_references
-- (20261106160300_payment_references.sql) like every other product's, so a Business reference can
-- never equal an Ads or HIMMIH one. The format, the screens and the functions that create the requests
-- stay exactly as they are: a BEFORE INSERT trigger swaps the value those functions draw for one
-- claimed in the registry, with the same prefix; RETURNING hands the claimed value back to them.
--
-- Additive: one trigger function, two triggers, and the references already handed out registered.
--
-- ROLLBACK (as postgres, in one transaction):
--   drop trigger if exists business_plan_requests_reference on public.business_plan_requests;
--   drop trigger if exists business_credit_requests_reference on public.business_credit_requests;
--   drop function if exists public.business_payment_reference_claim();
--
-- Not applied by this commit: rehearse inside BEGIN … ROLLBACK first (AGENTS.md).

do $guard$
begin
  if to_regclass('public.payment_references') is null or to_regprocedure('public.payment_reference_new(text, text)') is null then
    raise exception 'apply 20261106160300_payment_references.sql first';
  end if;
  if to_regclass('public.business_plan_requests') is null or to_regclass('public.business_credit_requests') is null then
    raise exception 'apply 20261106160000_himmih_business_plans.sql and 20261106160100_himmih_business_panfilo.sql first';
  end if;
end
$guard$;

-- The references handed out before this migration.
insert into public.payment_references (reference, source, created_at)
select r.reference, 'business_plan_requests', r.created_at from public.business_plan_requests r
on conflict (reference) do nothing;
insert into public.payment_references (reference, source, created_at)
select r.reference, 'business_credit_requests', r.created_at from public.business_credit_requests r
on conflict (reference) do nothing;

/** Replaces the drawn HB-/HC- value with one claimed in the registry (same prefix). */
create or replace function public.business_payment_reference_claim()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  new.reference := public.payment_reference_new(split_part(new.reference, '-', 1), tg_table_name::text);
  return new;
end;
$$;
revoke all on function public.business_payment_reference_claim() from public, anon, authenticated;

drop trigger if exists business_plan_requests_reference on public.business_plan_requests;
create trigger business_plan_requests_reference
  before insert on public.business_plan_requests
  for each row execute function public.business_payment_reference_claim();

drop trigger if exists business_credit_requests_reference on public.business_credit_requests;
create trigger business_credit_requests_reference
  before insert on public.business_credit_requests
  for each row execute function public.business_payment_reference_claim();
