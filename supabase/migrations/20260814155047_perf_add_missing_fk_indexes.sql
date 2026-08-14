-- Das 48 FKs sem indice apontadas pelo advisor, a maioria sao colunas de auditoria
-- (created_by/updated_by/reviewed_by) raramente usadas em filtros. Estas 6 sao as
-- que participam em navegacao/join real (listas filtradas por sessao, plano,
-- categoria, conta bancaria, demanda) e por isso valem o custo de escrita extra.
create index if not exists idx_ai_usage_events_session_id on public.ai_usage_events (session_id);
create index if not exists idx_ai_subscriptions_plan_id on public.ai_subscriptions (plan_id);
create index if not exists idx_payment_claims_bank_account_id on public.payment_claims (bank_account_id);
create index if not exists idx_payment_claims_category_id on public.payment_claims (category_id);
create index if not exists idx_financial_transactions_pricing_plan_id on public.financial_transactions (pricing_plan_id);
create index if not exists idx_user_locations_demand_id on public.user_locations (demand_id);
