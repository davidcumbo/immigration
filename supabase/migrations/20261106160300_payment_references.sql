-- Payment references — one generator for every bank transfer on the platform.
--
-- Owner, 2026-11-06: "Ponha a geração de referência de transferência, que já meteste no himmih
-- business, em todos sistema de transferência incluindo no himmih ads e himmih social".
--
-- A reference is a product prefix and 8 characters, e.g. HP-4F9A20C1 — the format HIMMIH Business
-- already hands out. The payer writes it on the transfer; whoever confirms the money finds the
-- request by it. The prefix says which queue to look in:
--
--   HB  HIMMIH Business plan                business_plan_requests       (20261106160000)
--   HC  HIMMIH Business Panfilo.ai credits  business_credit_requests     (20261106160100)
--   HP  HIMMIH plan                         ai_subscription_requests     (20261106150300)
--   HK  HIMMIH credits                      ai_credit_purchase_requests  (20261106150300)
--   HT  another payment HIMMIH asks for in the support conversation ("Pagar")
--                                           payment_assistance_sessions  (20261106150300)
--   HA  HIMMIH Ads deposit                  ad_transfer_deposits         (20261106150100)
--
-- Every reference is claimed in this registry before it is handed out, so none is ever given twice —
-- not even across products. The registry is internal: no client role can read or write it, and the
-- generator is reachable only from the SECURITY DEFINER functions that create requests.
--
-- Additive: one table and one function. Not applied by this commit: rehearse inside
-- BEGIN … ROLLBACK first (AGENTS.md).

create table if not exists public.payment_references (
  reference text primary key constraint payment_references_format check (reference ~ '^H[ABCKPT]-[0-9A-Z]{8}$'),
  source text not null constraint payment_references_source check (source in (
    'business_plan_requests', 'business_credit_requests', 'ai_subscription_requests',
    'ai_credit_purchase_requests', 'payment_assistance_sessions', 'ad_transfer_deposits')),
  created_at timestamptz not null default now()
);

comment on table public.payment_references is
  'Every bank-transfer reference ever handed out (HB/HC Business, HP/HK/HT HIMMIH, HA Ads). Internal: written only by payment_reference_new().';

alter table public.payment_references enable row level security;
revoke all on public.payment_references from public, anon, authenticated;

/**
 * Claims a new reference for one kind of request and returns it. The prefix must match the table the
 * reference is for (HB → business_plan_requests, …). Collisions are retried; the caller's transaction
 * owns the claim, so a request that fails takes its reference back with it.
 */
create or replace function public.payment_reference_new(p_prefix text, p_source text)
returns text language plpgsql volatile security definer
set search_path = pg_catalog, public
as $$
declare
  v_expected text := case p_prefix
    when 'HB' then 'business_plan_requests'
    when 'HC' then 'business_credit_requests'
    when 'HP' then 'ai_subscription_requests'
    when 'HK' then 'ai_credit_purchase_requests'
    when 'HT' then 'payment_assistance_sessions'
    when 'HA' then 'ad_transfer_deposits'
  end;
  v_reference text;
  v_attempt integer := 0;
begin
  if v_expected is null or p_source is null or v_expected <> p_source then
    raise exception 'payment reference: unknown prefix % for %', coalesce(p_prefix, 'null'), coalesce(p_source, 'null')
      using errcode = '22023';
  end if;
  loop
    v_attempt := v_attempt + 1;
    v_reference := p_prefix || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    begin
      insert into public.payment_references (reference, source) values (v_reference, p_source);
      return v_reference;
    exception when unique_violation then
      if v_attempt >= 5 then
        raise;
      end if;
    end;
  end loop;
end;
$$;

revoke all on function public.payment_reference_new(text, text) from public, anon, authenticated;
