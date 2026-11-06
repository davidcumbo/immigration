# Prompt de deploy — planos do HIMMIH Business (trabalho de 2026-11-06)

Cole este prompt numa sessão com acesso à produção. Nada do que está abaixo foi aplicado ou
publicado pela sessão que o escreveu (ramo `claude/optimistic-faraday-us4nfd`); a decisão de
publicar é do dono, passo a passo e pela ordem indicada. O guia é `docs/himmih-business.md` §4g.

---

Publica os planos do HIMMIH Business **a partir do commit `0f7fc45`** do ramo
`claude/optimistic-faraday-us4nfd` (`git fetch origin claude/optimistic-faraday-us4nfd && git checkout 0f7fc45`
antes de tudo: o ramo já tem trabalho mais recente, que NÃO entra nesta publicação) **por esta ordem**,
parando em qualquer passo que falhe. Nunca apliques uma migração sem a ensaiar primeiro dentro de
`BEGIN … ROLLBACK`, e corre as suites de base de dados locais antes (AGENTS.md). Nunca me peças
para colar tokens no chat.

1. **Portas no ramo**: `npm run lint`, `npm run lint:worker`, `npm run security:check`, `npm test`,
   `npm run build`, `npm run build:app`, e
   `BUSINESS_TEST_DATABASE_URL=postgresql://…/business_test bash supabase/tests/run_business_db_tests.sh`
   (base descartável terminada em `_test`; inclui a suite nova `business_plans_authorization.sql`).

2. **Migração `supabase/migrations/20261106120000_himmih_business_plans.sql`** — primeiro o ensaio
   em produção dentro de `BEGIN; … ROLLBACK;` (API de gestão do Supabase com o token do `.mcp.json`,
   como SQL do postgres; mostra-me só ok ou o erro). No ensaio confirma:
   - `select string_agg(code || ':' || price_cents || ':' || duration_months, ',' order by sort_order) from public.business_plans`
     → `passaport:2900:1,trip:14900:6,visa:24900:12` (USD);
   - os dois patches no sítio entraram:
     `select position('business_plan_require_seat' in pg_get_functiondef('public.business_invite_member(uuid,text,text)'::regprocedure)) > 0`
     e `select position('business_plan_require' in pg_get_functiondef('public.business_talents_require(uuid)'::regprocedure)) > 0`
     (a migração recusa-se, sem alterar nada, se a definição em vigor não tiver o ponto esperado);
   - os interruptores ficam **desligados**:
     `select key, value from public.business_settings where key like 'business.plans.%'` → os dois `false`;
   - `select count(*) from public.organization_plans` → 0 (com os planos desligados ninguém começa o mês grátis);
   - a tarefa diária: `select schedule from cron.job where jobname = 'business-plans-daily'` → `13 8 * * *`
     (a própria migração falha se outro job disparar às 08:13).
   Depois de aplicar: `node supabase/tests/cron_spacing.mjs` (só lê os horários) → tudo PASS.

3. **Worker e site**: `npm run cf:deploy` e `npm run pages:deploy`. O Worker passa a ter
   `POST /api/biz/billing/checkout`, as funções novas no gateway do Business e um ramo no webhook do
   Stripe (`worker/business/billing.ts`) antes dos pacotes de créditos. **Não há segredos novos**
   (usa `STRIPE_SECRET_KEY` e `STRIPE_WEBHOOK_SECRET`, que já existem). No painel do Stripe, o
   endpoint do webhook já recebe `checkout.session.completed`, `checkout.session.expired`,
   `checkout.session.async_payment_succeeded`, `charge.refunded` e `charge.dispute.created` (os do
   Ads); confirma só que estão lá.

4. **Verificar com os planos desligados** (nada muda para as organizações):
   - business.immitrip.com com uma conta de equipa HIMMIH: Administração › **Planos** mostra os três
     planos, o mês grátis (30 dias, Passaport) e "Os planos estão desligados"; o menu tem **Plano**
     (só a equipa o vê enquanto o interruptor está desligado).
   - Com uma conta normal: convidar, publicar empregos e Talentos funcionam como hoje.

5. **Lançamento — só quando eu decidir** (não o faças nesta sessão sem a minha ordem):
   - Administração › Definições › "Planos" → ligado. Cada organização verificada recebe o mês
     grátis nesse momento (notificação aos proprietários, administradores e gestores de faturação).
   - Pagamentos com cartão: só depois de um pagamento de teste em modo de teste do Stripe; depois
     Administração › Definições › "Planos pagos com cartão (Stripe)" → ligado.
   - Transferências: os pedidos chegam a Administração › Planos com a referência `HB-…`; aprova só
     depois de a transferência ter chegado.

6. **Se algo correr mal**: desligar `business.plans.enabled` devolve tudo ao comportamento de hoje
   (cada verificação regressa logo). Worker: `wrangler rollback`. A migração é aditiva (tabelas
   novas, dois patches que só acrescentam uma linha a cada função) e pode ficar.
