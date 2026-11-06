# Prompt de deploy — referências de transferência em todo o lado (trabalho de 2026-11-06)

Cole este prompt numa sessão com acesso à produção. Nada do que está abaixo foi aplicado ou
publicado pela sessão que o escreveu (ramo `claude/optimistic-faraday-us4nfd`); a decisão de
publicar é do dono, passo a passo e pela ordem indicada. O guia é `docs/payment-references.md`.

Este prompt publica **também** o que os prompts 05 (planos do Business) e 06 (Panfilo.ai para
negócio) descrevem, com o Worker e o site publicados uma só vez. Se já publicaste o 05 e o 06,
salta o passo 2 e faz o resto.

---

Publica, **a partir do commit que adicionou este ficheiro**
(`git fetch origin claude/optimistic-faraday-us4nfd && git checkout "$(git log --diff-filter=A --format=%h -1 origin/claude/optimistic-faraday-us4nfd -- docs/immitrip-platform/07-deploy-prompt-2026-11-06-transfer-references.md)"`
antes de tudo: o ramo pode ter trabalho mais recente, que NÃO entra nesta publicação) **por esta
ordem**, parando em qualquer passo que falhe. Nunca apliques uma migração sem a ensaiar primeiro
dentro de `BEGIN … ROLLBACK`, e corre as suites de base de dados locais antes (AGENTS.md). Nunca me
peças para colar tokens no chat.

1. **Portas no commit**: `npm run lint`, `npm run lint:worker`, `npm run security:check`, `npm test`,
   `npm run build`, `npm run build:app`, e as três suites de base de dados em bases descartáveis
   terminadas em `_test`:
   `ADS_TEST_DATABASE_URL=postgresql://…/ads_test bash supabase/tests/run_ads_db_tests.sh`,
   `BUSINESS_TEST_DATABASE_URL=postgresql://…/business_test bash supabase/tests/run_business_db_tests.sh` e
   `PLATFORM_TEST_DATABASE_URL=postgresql://…/platform_test bash supabase/tests/run_platform_db_tests.sh`
   (incluem as suites novas `ads_transfer_deposits.sql` e `transfer_references.sql`).

2. **Se o 05 e o 06 ainda não foram publicados**: as migrações
   `20261106120000_himmih_business_plans.sql`, `20261106130000_himmih_business_panfilo.sql` e
   `20261106140000_himmih_business_audience.sql`, por esta ordem, cada uma com o ensaio e as
   verificações do passo 2 do prompt 05 e dos passos 2 e 2b do prompt 06 (estão em
   `docs/immitrip-platform/`; ignora neles o commit `0f7fc45` e a publicação do Worker e do site —
   este prompt faz isso no passo 7).

3. **Migração `supabase/migrations/20261106150000_payment_references.sql`** (o registo de todas as
   referências). Ensaio em produção dentro de `BEGIN; … ROLLBACK;` (API de gestão do Supabase com o
   token do `.mcp.json`, como SQL do postgres; mostra-me só ok ou o erro). No ensaio confirma:
   - `select count(*) from public.payment_references` → 0;
   - fechado aos clientes: `select has_table_privilege('authenticated', 'public.payment_references', 'select'), has_function_privilege('authenticated', 'public.payment_reference_new(text, text)', 'execute')` → `f`, `f`.

4. **Migração `supabase/migrations/20261106150100_himmih_ads_transfer_deposits.sql`** (depósito
   por transferência no Ads). Mesmo ensaio. Se a migração disser "refusing to replace it", **pára e
   mostra-me**: alguém alterou `ads_billing_overview` em produção. No ensaio confirma:
   - o interruptor fica **desligado**: `select value from public.ads_settings where key = 'billing.transfer_deposits'` → `false`;
   - `select count(*) from public.ads_rollback_20261106150100` → 1 (a versão anterior guardada);
   - a tabela fechada: `select count(*) from information_schema.role_table_grants where grantee in ('anon', 'authenticated') and table_name = 'ad_transfer_deposits'` → 0.

5. **Migração `supabase/migrations/20261106150200_himmih_business_payment_references.sql`**
   (o Business passa a usar o registo). Mesmo ensaio; confirma:
   - `select count(*) from pg_trigger where tgname in ('business_plan_requests_reference', 'business_credit_requests_reference')` → 2;
   - as referências já dadas foram registadas:
     `select (select count(*) from public.payment_references where source like 'business_%') = (select count(*) from public.business_plan_requests) + (select count(*) from public.business_credit_requests)` → `t`.

6. **Migração `supabase/migrations/20261106150300_transfer_references_platform.sql`** (HIMMIH:
   planos `HP-`, créditos `HK-`, botão "Pagar" `HT-`). Mesmo ensaio; se disser "refusing to replace
   it", **pára e mostra-me**. No ensaio confirma:
   - `select count(*) from public.fin_rollback_20261106150300` → 4;
   - o que estava à espera recebeu referência:
     `select count(*) from public.ai_subscription_requests where status = 'pending' and reference is null` → 0,
     o mesmo em `public.ai_credit_purchase_requests`, e
     `select count(*) from public.payment_assistance_sessions where active and reference is null` → 0;
   - `select count(*) from pg_proc where proname = 'fin_create_payment_claim'` → 1.
   Depois de aplicar as quatro (passos 3 a 6), ensaia cada uma **segunda vez** dentro de
   `BEGIN; … ROLLBACK;`: têm de passar (são idempotentes).

7. **Worker e site**: `npm run cf:deploy` e `npm run pages:deploy`. **Não há segredos nem bindings
   novos.** O Worker passa a deixar passar no gateway do Ads `ads_request_transfer_deposit`,
   `ads_cancel_transfer_deposit`, `ads_admin_transfer_deposits` e `ads_admin_review_transfer_deposit`
   (além de tudo o que o 05 e o 06 descrevem, se o passo 2 se aplicou).

8. **Verificar** (os interruptores ficam como estão; no fim cancela ou recusa os pedidos de teste):
   - immitrip.com com uma conta de teste: Créditos → pedir um pacote → o aviso mostra a referência
     `HK-…`, e a página de Créditos mostra-a com o botão copiar.
   - Admin › Créditos: o pedido mostra a referência e a pesquisa por parte dela encontra-o.
   - Admin: ligar "Pagar" para a conta de teste → no chat de suporte, "Pagar" mostra a referência
     (e deixa escolher quando há mais do que uma); "Já paguei" grava-a:
     `select reference from public.payment_claims order by created_at desc limit 1`.
     Finanças › Pagamentos por confirmar mostra a referência.
   - business.immitrip.com (numa organização de teste, com a equipa HIMMIH): pedir um plano por
     transferência → a referência `HB-…` está em `public.payment_references`.
   - ads.immitrip.com: Faturação mostra só o cartão (o interruptor está desligado); Administração ›
     Faturação e reembolsos mostra "Transferências bancárias" com o aviso de que estão desligadas.
   - Se o passo 2 se aplicou: também as verificações do passo 4 do prompt 05 e do passo 4 do 06.

9. **Lançar as transferências no Ads — só quando eu decidir** (não o faças nesta sessão sem a minha
   ordem): Administração do Ads › Configuração do sistema › `billing.transfer_deposits` → ligado.
   Primeiro um teste pequeno: pedir, transferir com a referência `HA-…`, confirmar em Administração ›
   Faturação e reembolsos › Transferências bancárias **só depois de o dinheiro chegar**, e ver o saldo subir.

10. **Se algo correr mal**: desligar `billing.transfer_deposits` fecha os pedidos novos no Ads
    (cancelar continua possível). Worker: `wrangler rollback`. Cada migração tem no cabeçalho o
    caminho de reversão (as funções substituídas estão guardadas em `ads_rollback_20261106150100` e
    `fin_rollback_20261106150300`); o registo e as colunas `reference` podem ficar.
