# Prompt de deploy — Kiswahili no HIMMIH, HIMMIH Ads e HIMMIH Business (trabalho de 2026-11-06)

Cole este prompt numa sessão com acesso à produção. Nada do que está abaixo foi aplicado ou
publicado pela sessão que o escreveu (ramo `claude/optimistic-faraday-us4nfd`); a decisão de
publicar é do dono, passo a passo e pela ordem indicada.

O Kiswahili (`sw`, Kiswahili sanifu) entra no **mesmo** sistema de traduções das quatro línguas
que já existem: um dicionário por produto (`src/lib/i18n/locales/sw.ts`, `src/ads/i18n/sw.ts`,
`src/business/i18n/sw.ts`), com as mesmas chaves que os testes exigem, e as mesmas listas de
línguas na base de dados. Nada se liga por interruptor: depois de publicado, o Kiswahili aparece
nos seletores de idioma dos três produtos.

Este prompt publica **também** o que os prompts 05, 06 e 07 descrevem, com o Worker e o site
publicados uma só vez. Se já publicaste esses, salta o passo 2.

---

Publica, **a partir do commit que adicionou este ficheiro**
(`git fetch origin claude/optimistic-faraday-us4nfd && git checkout "$(git log --diff-filter=A --format=%h -1 origin/claude/optimistic-faraday-us4nfd -- docs/immitrip-platform/08-deploy-prompt-2026-11-06-kiswahili.md)"`
antes de tudo: o ramo pode ter trabalho mais recente, que NÃO entra nesta publicação) **por esta
ordem**, parando em qualquer passo que falhe. Nunca apliques uma migração sem a ensaiar primeiro
dentro de `BEGIN … ROLLBACK`, e corre as suites de base de dados locais antes (AGENTS.md). Nunca me
peças para colar tokens no chat.

1. **Portas no commit**: `npm run lint`, `npm run lint:worker`, `npm run security:check`, `npm test`,
   `npm run build`, `npm run build:app`, e as três suites de base de dados em bases descartáveis
   terminadas em `_test`:
   `ADS_TEST_DATABASE_URL=postgresql://…/ads_test bash supabase/tests/run_ads_db_tests.sh`,
   `BUSINESS_TEST_DATABASE_URL=postgresql://…/business_test bash supabase/tests/run_business_db_tests.sh` e
   `PLATFORM_TEST_DATABASE_URL=postgresql://…/platform_test bash supabase/tests/run_platform_db_tests.sh`.

2. **Se o 05, o 06 e o 07 ainda não foram publicados**: os passos 2 a 6 do prompt 07 (que incluem
   os do 05 e do 06), com os mesmos ensaios e verificações; ignora neles o commit indicado e a
   publicação do Worker e do site — este prompt faz isso no passo 5.

3. **Migração `supabase/migrations/20261106160000_himmih_business_swahili_language.sql`**
   (HIMMIH Business: `business_set_preferences` e `business_bootstrap` aceitam `sw`). Ensaio em
   produção dentro de `BEGIN; … ROLLBACK;` (API de gestão do Supabase com o token do `.mcp.json`,
   como SQL do postgres; mostra-me só ok ou o erro). Se disser "refusing to replace it", **pára e
   mostra-me**: alguém alterou essas funções em produção. No ensaio confirma:
   - `select count(*) from public.business_rollback_20261106160000` → 2;
   - `select pg_get_functiondef('public.business_set_preferences(text, text)'::regprocedure) like '%''sw''%'` → `t`;
   - fechada aos clientes: `select has_table_privilege('authenticated', 'public.business_rollback_20261106160000', 'select')` → `f`.

4. **Migração `supabase/migrations/20261106170000_swahili_platform_languages.sql`** (HIMMIH: os
   pedidos de proposta do Panfilo.ai e as suas traduções aceitam `sw`; uma conta em Kiswahili
   recebe os pedidos traduzidos para Kiswahili). Mesmo ensaio; se disser "refusing to replace it",
   **pára e mostra-me**. No ensaio confirma:
   - `select count(*) from public.platform_rollback_20261106170000` → 2;
   - as duas tabelas aceitam `sw`:
     `select count(*) from pg_constraint where conname in ('panfilo_requests_language_check', 'panfilo_request_texts_language_check') and pg_get_constraintdef(oid) like '%''sw''%'` → 2;
   - `select has_table_privilege('authenticated', 'public.platform_rollback_20261106170000', 'select')` → `f`.
   Depois de aplicar as duas (passos 3 e 4), ensaia cada uma **segunda vez** dentro de
   `BEGIN; … ROLLBACK;`: têm de passar sem mudar nada (são idempotentes).

5. **Worker e site**: `npm run cf:deploy` e `npm run pages:deploy` (o mesmo build leva o HIMMIH, o Ads e o
   Business, como nos prompts 05 a 07). **Não há segredos nem bindings
   novos.** O Worker passa a reconhecer `sw` no Panfilo.ai (abertura, tradução dos pedidos,
   ferramentas) e no Panfilo.ai para negócio.

6. **Verificar** (com contas de teste; no fim volta a pôr o idioma que tinham):
   - immitrip.com, sem sessão: o símbolo de idioma no ecrã de entrada mostra "Kiswahili"; ao
     escolhê-lo o ecrã fica em Kiswahili ("Ingia", "Fungua akaunti").
   - immitrip.com, com sessão: Definições › Idioma mostra "🇹🇿 Kiswahili"; ao escolher, o feed, as
     Definições e o Painel de Viagem ficam em Kiswahili e o Panfilo.ai abre em Kiswahili. A
     preferência fica guardada: `select language from public.profiles where id = '<conta de teste>'` → `sw`.
   - ads.immitrip.com: Definições › Idioma → Kiswahili; os botões não saem do ecrã num telemóvel.
   - business.immitrip.com: o idioma da organização/conta → Kiswahili; o Panfilo.ai para negócio
     abre em Kiswahili.
   - App nativa (se publicada): o mesmo que o site, pelas Definições.
   - As páginas institucionais (`/about`, `/platform`, `/investors`, `/terms`, `/privacy`, `/cookies`,
     `/accessibility`) abrem em Kiswahili com o idioma escolhido ("Kuhusu sisi", "Masharti ya Huduma",
     "Sera ya Faragha"); nas quatro outras línguas, Sobre, Plataforma, Investidores e Acessibilidade
     passam a dizer cinco línguas e mostram "Última atualização" de 6 de novembro de 2026. O HTML
     estático que o Google lê continua em português.

7. **O que fica para depois (já sabido, não é falha)**: as notificações e os e-mails escritos pela
   base de dados, os guias de países e os nomes dos países ainda não têm texto em Kiswahili:
   uma conta em Kiswahili recebe-os na língua de recurso que já recebia (português nas
   notificações, inglês nos nomes dos países). Nada fica em branco nem falha.

8. **Se algo correr mal**: o Kiswahili sai dos seletores com `wrangler rollback` e a publicação
   anterior do site. Cada migração tem no cabeçalho o caminho de reversão (as funções substituídas
   estão em `business_rollback_20261106160000` e `platform_rollback_20261106170000`); só reverter a
   20261106170000 enquanto nenhuma linha tiver `sw`.
