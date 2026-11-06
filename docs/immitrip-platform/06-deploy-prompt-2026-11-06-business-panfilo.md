# Prompt de deploy — Panfilo.ai para negócio (trabalho de 2026-11-06)

Cole este prompt numa sessão com acesso à produção. Nada do que está abaixo foi aplicado ou
publicado pela sessão que o escreveu (ramo `claude/optimistic-faraday-us4nfd`); a decisão de
publicar é do dono, passo a passo e pela ordem indicada. O guia é `docs/himmih-business.md` §4h.
Pressupõe os planos (`05-deploy-prompt-2026-11-06-business-plans.md`) já aplicados.

---

Publica o Panfilo.ai para negócio (ramo `claude/optimistic-faraday-us4nfd`) **por esta ordem**,
parando em qualquer passo que falhe. Nunca apliques uma migração sem a ensaiar primeiro dentro de
`BEGIN … ROLLBACK`, e corre as suites de base de dados locais antes (AGENTS.md). Nunca me peças
para colar tokens no chat.

1. **Portas no ramo**: `npm run lint`, `npm run lint:worker`, `npm run security:check`, `npm test`,
   `npm run build`, `npm run build:app`, e
   `BUSINESS_TEST_DATABASE_URL=postgresql://…/business_test bash supabase/tests/run_business_db_tests.sh`
   (base descartável terminada em `_test`; inclui a suite nova `business_panfilo_authorization.sql`).

2. **Migração `supabase/migrations/20261106130000_himmih_business_panfilo.sql`** — depois da dos
   planos. Primeiro o ensaio em produção dentro de `BEGIN; … ROLLBACK;` (API de gestão do Supabase
   com o token do `.mcp.json`, como SQL do postgres; mostra-me só ok ou o erro). No ensaio confirma:
   - o interruptor fica **desligado**:
     `select value from public.business_settings where key = 'business.panfilo.enabled'` → `false`;
   - os tectos vêm dos planos de IA da plataforma:
     `select string_agg(code || ':' || ai_plan_code, ',' order by sort_order) from public.business_plans`
     → `passaport:visa,trip:visa,visa:visa`, e `select count(*) from public.ai_plans where code = 'visa' and is_active` → 1;
   - os pacotes em dólares:
     `select string_agg(code || ':' || credits || ':' || price_cents, ',' order by sort_order) from public.business_ai_credit_packs`
     → `starter:2500:500,growth:10000:1800,scale:30000:4900`;
   - as tabelas novas estão fechadas (RLS ligado, nenhuma concessão ao `anon`/`authenticated`):
     `select count(*) from pg_tables where tablename like 'business_ai_%' or tablename like 'business_credit_%'` → 9, e
     `select count(*) from information_schema.role_table_grants where grantee in ('anon','authenticated') and (table_name like 'business_ai_%' or table_name like 'business_credit_%')` → 0;
   - `select public.business_role_allows('MEMBER','panfilo.use'), public.business_role_allows('ANALYST','panfilo.use')` → `f`, `t`.
   Depois de aplicar, nada muda para ninguém: o interruptor está desligado.

3. **Worker e site**: `npm run cf:deploy` e `npm run pages:deploy`. O Worker passa a ter
   `POST /api/biz/panfilo/turn`, `/conversation`, `/reset`, `/tool` e `POST /api/biz/billing/credits`,
   as funções novas no gateway do Business e o ramo dos créditos no webhook do Stripe
   (`worker/business/billing.ts`, antes dos pacotes de créditos da plataforma; se as funções da
   Business ainda não existirem, um reembolso segue para o fluxo da plataforma em vez de ficar em
   "retry"). **Não há segredos nem bindings novos**: usa a cadeia de modelos do Panfilo.ai, o
   Durable Object `AI_ASSISTANT` (um objeto à parte por membro para as conversas de negócio,
   `business:<utilizador>`, UE) e `STRIPE_SECRET_KEY`.

4. **Verificar com o interruptor desligado**:
   - business.immitrip.com com uma conta de equipa HIMMIH: o menu tem **Panfilo.ai**; a página abre
     o chat (a equipa pode usá-lo antes do lançamento); Administração › **Panfilo.ai** mostra os
     tectos por plano (VISA), os três pacotes, a fila de transferências e "oferecer créditos".
   - Faz duas perguntas numa organização de teste: a resposta chega em streaming, o uso da sessão
     sobe na linha do compositor e `select status, held_units, settled_units from public.business_ai_turns order by created_at desc limit 2`
     mostra `settled` (nada fica `held`).
   - Com uma conta normal: o menu não mostra Panfilo.ai e `/panfilo` volta ao início.

5. **Lançamento — só quando eu decidir** (não o faças nesta sessão sem a minha ordem):
   - Administração › Definições › "Panfilo.ai para negócio" → ligado.
   - Créditos por cartão: seguem o interruptor "Planos pagos com cartão (Stripe)"; testa primeiro
     um pacote em modo de teste do Stripe.
   - Transferências de créditos: chegam a Administração › Panfilo.ai com a referência `HC-…`;
     confirma só depois de a transferência ter chegado.

6. **Se algo correr mal**: desligar `business.panfilo.enabled` fecha o chat e a compra de créditos
   (verificado na base de dados a cada turno). Worker: `wrangler rollback`. A migração é aditiva
   (tabelas e funções novas, uma coluna nova com valor por omissão em `business_plans`, a função de
   permissões recriada com a permissão nova) e pode ficar.
