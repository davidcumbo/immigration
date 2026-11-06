# Prompt de deploy — Kiswahili no HIMMIH, HIMMIH Ads e HIMMIH Business (trabalho de 2026-11-06)

Cole este prompt numa sessão com acesso à produção. Nada do que está abaixo foi aplicado ou
publicado pela sessão que o escreveu (ramo `claude/optimistic-faraday-us4nfd`); a decisão de
publicar é do dono, passo a passo e pela ordem indicada.

O Kiswahili (`sw`, Kiswahili sanifu) entra no **mesmo** sistema de traduções das quatro línguas
que já existem: um dicionário por produto (`src/lib/i18n/locales/sw.ts`, `src/ads/i18n/sw.ts`,
`src/business/i18n/sw.ts`), com as mesmas chaves que os testes exigem, e as mesmas listas de
línguas na base de dados. Nada se liga por interruptor: depois de publicado, o Kiswahili aparece
nos seletores de idioma dos três produtos.

Os prompts 05, 06 e 07 **já foram publicados** (a partir do commit `286b53a`). Este prompt publica
só o que veio depois: os commits do Kiswahili `41f0db6`, `1229391`, `2f88332`, `21ad96e`,
`b9efe85`, `90fed53` e o commit que alterou este ficheiro pela última vez — nada mais.

---

Publica, **a partir do último commit que alterou este ficheiro**
(`git fetch origin claude/optimistic-faraday-us4nfd && git checkout "$(git log --format=%h -1 origin/claude/optimistic-faraday-us4nfd -- docs/immitrip-platform/08-deploy-prompt-2026-11-06-kiswahili.md)"`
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

2. **Nada fora do Kiswahili, e o 07 já está em produção** (para não haver conflito com outros commits):
   - `git log --oneline 286b53a..HEAD` lista só os commits do Kiswahili nomeados acima; se aparecer
     outro, **pára e mostra-me**;
   - `git diff --stat 286b53a..HEAD -- supabase/migrations` mostra só três ficheiros novos:
     `20261106160000_himmih_business_swahili_language.sql`, `20261106170000_swahili_platform_languages.sql`
     e `20261106180000_notifications_five_languages.sql` (nenhuma migração antiga alterada);
   - em produção, as migrações dos prompts 05 a 07 estão aplicadas:
     `select to_regclass('public.payment_references') is not null, to_regclass('public.business_plans') is not null, to_regprocedure('public.payment_reference_new(text, text)') is not null`
     → `t`, `t`, `t`; se alguma der `f`, **pára e mostra-me** (o Worker deste commit conta com elas);
   - as três migrações deste prompt ainda não estão aplicadas:
     `select to_regclass('public.notification_translations'), to_regclass('public.platform_rollback_20261106170000'), to_regclass('public.business_rollback_20261106160000')`
     → três `null` (se já existirem, foram aplicadas antes: mostra-me em vez de seguir).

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
4b. **Migração `supabase/migrations/20261106180000_notifications_five_languages.sql`** (todas as
   notificações e e-mails escritos pela base de dados na língua de quem os lê: pt/en/fr/es/sw).
   Mesmo ensaio; se disser "refusing to replace it", **pára e mostra-me**: alguém alterou
   `render_notification_email`, `booking_notifications_write` ou `request_mfa_reset` em produção.
   No ensaio confirma:
   - `select count(*) from public.notification_translations` → 465;
   - `select count(*) from public.platform_rollback_20261106180000` → 3;
   - `select count(*) from pg_trigger where tgname = 'aa_notifications_localize'` → 1;
   - o catálogo fechado: `select has_table_privilege('authenticated', 'public.notification_translations', 'select')` → `f`;
   - um e-mail em Kiswahili: `select subject from public.render_notification_email('booking_request', 'sw', '{}'::jsonb)` → `Ombi jipya la kuweka nafasi`;
   - ainda dentro do ensaio, uma notificação de teste para uma conta de teste com `preferred_language = 'en'`:
     `insert into public.notifications (user_id, type, title, content, status, dedupe_key) values ('<conta en>', 'post_moderation', 'Publicação aprovada', 'A sua publicação foi aprovada e já está visível no feed.', 'sent', 'rehearsal') returning title, content`
     → `Post approved`, `Your post was approved and is now visible in the feed.` (o `ROLLBACK` apaga-a).
   Depois de aplicar as três (passos 3, 4 e 4b), ensaia cada uma **segunda vez** dentro de
   `BEGIN; … ROLLBACK;`: têm de passar sem mudar nada (são idempotentes).

5. **Worker e site**: `npm run cf:deploy` e `npm run pages:deploy` (o mesmo build leva o HIMMIH, o Ads e o
   Business, como nos prompts 05 a 07; o que eles publicaram continua igual). **Não há segredos nem bindings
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
   - Notificações: com uma conta de teste em inglês e outra em Kiswahili, segue uma pessoa de
     teste (notificação "Novo companheiro") → chega como "New companion" / "Mwandani mpya". Uma
     conta em português continua a recebê-las exatamente como hoje. Uma marcação de teste por
     e-mail chega na língua do destinatário.
   - Destinos: `/countries/pt` em Kiswahili mostra "Ureno", "Mwongozo wa vitendo" e o guia em
     Kiswahili ("Viza ya D7"); em inglês, francês e espanhol o guia também está na língua do leitor
     (antes estava sempre em português).
   - As páginas institucionais (`/about`, `/platform`, `/investors`, `/terms`, `/privacy`, `/cookies`,
     `/accessibility`) abrem em Kiswahili com o idioma escolhido ("Kuhusu sisi", "Masharti ya Huduma",
     "Sera ya Faragha"); nas quatro outras línguas, Sobre, Plataforma, Investidores e Acessibilidade
     passam a dizer cinco línguas e mostram "Última atualização" de 6 de novembro de 2026. O HTML
     estático que o Google lê continua em português.

7. **Limites conhecidos (não são falhas)**: o texto que uma pessoa escreveu (a mensagem de um líder
   de comunidade, a nota de um revisor, o título de um pedido de ajuda) chega como foi escrito; as
   notificações já escritas antes do passo 4b ficam na língua em que foram escritas; as capitais
   ficam com o nome internacional em Kiswahili ("Nairobi", "Lisbon").

8. **Se algo correr mal**: o Kiswahili sai dos seletores com `wrangler rollback` e a publicação
   anterior do site. Cada migração tem no cabeçalho o caminho de reversão (as funções substituídas
   estão em `business_rollback_20261106160000`, `platform_rollback_20261106170000` e
   `platform_rollback_20261106180000`); só reverter a 20261106170000 enquanto nenhuma linha tiver
   `sw`. Para desligar só as traduções das notificações sem reverter nada:
   `alter table public.notifications disable trigger aa_notifications_localize`.
