# Prompt de deploy — o guia da primeira vez nos três produtos (2026-11-07)

Cole este prompt numa sessão com acesso à produção (a máquina com o `.env` de build e o `wrangler`
autenticado). A decisão de publicar é do dono, passo a passo e pela ordem indicada. Parar em qualquer passo
que falhe e mostrar-me o que aconteceu. Nunca me peças para colar tokens no chat.

O que entra (PR #3, ramo `feat/guia-primeira-vez`; plano em `docs/guia-primeira-vez.md`):
- **O guia da primeira vez** no immitrip.com (22 capítulos), no HIMMIH Ads (8) e no HIMMIH Business (10):
  balões de vidro que apontam para o controlo real na primeira visita a cada página; o resto do ecrã fica só
  desfocado; começa igual para todos; nada se salta ("Mais tarde" volta na próxima visita).
- **Worker**: a rota `GET/PUT /api/account/guide` (`worker/account/guide.ts`) e, nas gateways do Ads e do
  Business, as funções `ads_guide_get/set` e `business_guide_get/set` na lista fechada.
- **Privacidade e Cookies** dizem o que o guia guarda (datas 2026-11-07).
- **Dependências**: dompurify 3.4.17, body-parser 1.20.9, express 4.22.3, vite 6.4.5 — só patches, para os
  avisos crítico/altos que faziam falhar `npm audit --omit=dev --audit-level=high` no CI.
- **O `main` até `112d0215` está incluído** (junção `ad484f0f`): publicar daqui não desfaz nada do `main`.

---

## As migrações — já aplicadas; NÃO se aplica nada

Lido em produção em 2026-11-07 (só leitura): as últimas são `20261107190000 first_visit_guide_products`,
`20261107180000 first_visit_guide`, `20261107160000 ai_refund_worker_signed` (de outra sessão) e
`20261107150000 security_emergency_lockdown`.

- As duas do guia **já estão aplicadas**, ensaiadas antes em produção dentro de transações desfeitas
  (`node supabase/tests/first_visit_guide_live.mjs`: 10/10; `--products`: 8/8, ambos com o runbook de
  reversão). **Não se voltam a aplicar.**
- **NÃO corras `supabase db push` nem um "aplicar todas as pendentes"**: há no repositório migrações de
  pagamentos ainda não aplicadas (ex. `20261106120200_payments_contract_drop_stripe.sql`) que não fazem parte
  desta publicação.

---

## Atenção: o Worker de outra sessão

O ramo `claude/optimistic-faraday-us4nfd` (commit `a1c7c4eb`, "refunds only with the Worker's signature") muda o
Worker (`worker/ai/turn.ts`, `toolTurn.ts`, `refundSignature.ts`, `worker/index.ts`). A sua migração
`20261107160000` já está em produção, mas em 2026-11-07 às 11:30 UTC esse código **não estava no `main` nem no
Worker publicado** (última versão do Worker: 2026-11-07T08:42:43Z). Publicar este Worker sem ele é o estado de
hoje; mas se entretanto alguém o publicou, este deploy desfá-lo-ia. O passo 1 verifica isso.

---

Publica, **a partir do último commit que alterou este ficheiro**
(`git fetch origin feat/guia-primeira-vez main && git checkout "$(git log --format=%h -1 origin/feat/guia-primeira-vez -- docs/immitrip-platform/12-deploy-prompt-2026-11-07-first-visit-guide.md)"`),
por esta ordem:

1. **Nada se perde do que existe.**
   - `git merge-base --is-ancestor origin/main HEAD` — o `main` atual está contido. Se não estiver (o `main`
     avançou), **pára e mostra-me**: junta-se o `main` ao ramo e repetem-se as portas.
   - `npx wrangler deployments list --config wrangler.worker.jsonc`: a versão mais recente do Worker deve ser a
     de **2026-11-07T08:42:43Z**. Se houver uma mais nova, **pára e mostra-me** (outra sessão publicou o Worker;
     é preciso juntar o seu ramo antes).
   - Se `git merge-base --is-ancestor origin/claude/optimistic-faraday-us4nfd origin/main` for verdadeiro (o ramo
     dos reembolsos já entrou no `main`), confirma que também está neste commit (`--is-ancestor … HEAD`).
   - `git diff --stat origin/main...HEAD -- worker/billing 'src/lib/payments*' src/business/payments 'supabase/migrations/*payment*' 'supabase/migrations/*transfer*'`
     → vazio.
   - `git diff --name-only origin/main...HEAD -- supabase/migrations` → só as duas do guia (`20261107180000`,
     `20261107190000`).

2. **Portas no commit** (com o `.env` de produção):
   `NODE_OPTIONS=--max-old-space-size=6144 npm run lint`, `npm run lint:worker`, `npm run security:check`,
   `npm audit --omit=dev --audit-level=high`, `npm test`, `npm run build`, `npm run build:app`, e as três suites
   em bases descartáveis terminadas em `_test` (`run_ads_db_tests.sh`, `run_business_db_tests.sh`,
   `run_platform_db_tests.sh` — esta corre `first_visit_guide.sql`). Na nossa sessão: tudo verde, vitest
   10 445/10 445.

3. **A base de dados está como deve** (só leitura):
   - `select version from supabase_migrations.schema_migrations where version in ('20261107180000','20261107190000')` → as duas.
   - `select array_length(public.first_visit_guide_chapters(), 1)` → `40`;
     `select bool_value from public.platform_settings where key = 'first_visit_guide_enabled'` → `true`.
   - `node supabase/tests/first_visit_guide_live.mjs` e `--products` respondem **"not_rehearsable … applied
     already"** — é o esperado (as duas estão aplicadas).

4. **Fundir o PR #3 no `main`** (o site de produção é o `main` do projeto Pages `immi7`; publicar o site a partir
   de outro ramo vai para uma pré-visualização, não para produção). Depois `git checkout main && git pull`, e
   confirma que o `HEAD` é a junção do PR e que `git diff <commit do passo 1> HEAD` está vazio.

5. **Worker e site, a partir desse `main`**: `npm run cf:deploy` e depois `npm run pages:deploy`. O mesmo build
   leva immitrip.com, Business e Ads. Sem segredos nem bindings novos.

6. **Verificar**:
   - `curl -s -o /dev/null -w "%{http_code}" https://immitrip.com/api/account/guide` → `401` (a rota existe e
     pede sessão; antes era a página da App).
   - Com uma conta de teste no telemóvel: no Feed aparece o balão "Toque em + para criar." com o resto do ecrã
     desfocado; tocar no + avança; "Mais tarde" esconde até voltar ao Feed. Noutro aparelho, um capítulo
     concluído não volta. `select chapter, step, done from public.first_visit_guide_progress where user_id =
     '<conta de teste>'` acompanha.
   - ads.immitrip.com e business.immitrip.com: o primeiro balão aparece numa página com o seu capítulo
     (ex. Ads `/campaigns/new`, Business `/members`), nas cores e no modo da conta.
   - Acessibilidade › Visão com texto a 150% e contraste alto: o balão cresce e fica sólido.
   - `/privacy` e `/cookies` mostram "Última atualização: 7 de novembro de 2026" e a linha do guia.
   - Pagamentos, transferências e planos: exatamente como antes.

7. **Se algo correr mal**:
   - Calar o guia **sem perder o progresso de ninguém** e sem deploy:
     `update public.platform_settings set bool_value = false where key = 'first_visit_guide_enabled';`
   - Código: `npx wrangler rollback --config wrangler.worker.jsonc` e, no Pages, voltar a pôr em produção a
     publicação anterior (`112d021`).
   - Base de dados (só se for mesmo preciso): `docs/runbooks/first-visit-guide-products-rollback.sql` e depois
     `docs/runbooks/first-visit-guide-rollback.sql`, cada um numa transação, apagando a sua linha de
     `supabase_migrations.schema_migrations`.
