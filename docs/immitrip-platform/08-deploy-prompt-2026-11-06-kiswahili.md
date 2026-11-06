# Prompt de deploy — Kiswahili no HIMMIH TRIP, HIMMIH Ads e HIMMIH Business (trabalho de 2026-11-06)

Cole este prompt numa sessão com acesso à produção. A decisão de publicar é do dono, passo a passo e
pela ordem indicada.

O Kiswahili (`sw`, Kiswahili sanifu) entra no **mesmo** sistema de traduções das quatro línguas que já
existem: um dicionário por produto (`src/lib/i18n/locales/sw.ts`, `src/ads/i18n/sw.ts`,
`src/business/i18n/sw.ts`), as páginas institucionais, os guias e os nomes dos países, e as mesmas
listas de línguas na base de dados. Nada se liga por interruptor.

**Estado em 2026-11-06:**
- **As três migrações de língua já estão aplicadas em produção** (ensaiadas antes e depois em
  `BEGIN … ROLLBACK`) e registadas no histórico com números livres:
  `20261106190000_himmih_business_swahili_language`, `20261106190100_swahili_platform_languages`,
  `20261106190200_notifications_five_languages`. Desde então, as notificações escritas pela base de
  dados chegam a contas en/fr/es na sua língua (as contas em português não mudaram).
- **Pagamentos e transferências não fazem parte deste prompt.** O ramo foi alinhado com `origin/main`
  (a versão que está em produção, da outra sessão): em tudo o que é pagamentos, transferências,
  planos e Business vale o código do `main`, sem nenhuma alteração; este ramo = `origin/main` + só o
  trabalho de língua (com o nome HIMMIH TRIP, a regra do `main`).

---

Publica, **a partir do último commit que alterou este ficheiro**
(`git fetch origin claude/optimistic-faraday-us4nfd && git checkout "$(git log --format=%h -1 origin/claude/optimistic-faraday-us4nfd -- docs/immitrip-platform/08-deploy-prompt-2026-11-06-kiswahili.md)"`),
por esta ordem, parando em qualquer passo que falhe. Nunca me peças para colar tokens no chat.

1. **Nada além da língua em cima do que está publicado** (para não haver conflito com outros commits):
   - `git fetch origin main` e confirma que o commit de onde publicaste da última vez está contido
     neste: `git merge-base --is-ancestor <commit publicado> HEAD` → sucesso. Se o `main` andou depois
     da última publicação, `git log --oneline <commit publicado>..origin/main` mostra o que mais vai
     sair; se houver aí algo que não queiras publicar, **pára e mostra-me**.
   - `git diff --stat origin/main...HEAD -- worker/billing src/lib/payments* supabase/migrations/*payment* supabase/migrations/*transfer*`
     → vazio (nada de pagamentos ou transferências diferente do `main`).
   - Em produção, as três migrações de língua estão registadas:
     `select version from supabase_migrations.schema_migrations where version in ('20261106190000', '20261106190100', '20261106190200')` → 3 linhas.
     Não as voltes a aplicar (se o fizeres, não mudam nada: são idempotentes).

2. **Portas no commit**: `npm run lint`, `npm run lint:worker`, `npm run security:check`, `npm test`,
   `npm run build`, `npm run build:app`, e as três suites de base de dados em bases descartáveis
   terminadas em `_test` (`run_ads_db_tests.sh`, `run_business_db_tests.sh`, `run_platform_db_tests.sh`).

3. **Worker e site**: `npm run cf:deploy` e `npm run pages:deploy` (o mesmo build leva o HIMMIH TRIP,
   o Ads e o Business). **Não há segredos nem bindings novos.** O Worker passa a reconhecer `sw` no
   Panfilo.ai (abertura, tradução dos pedidos, ferramentas) e no Panfilo.ai para negócio.

4. **Verificar** com contas de teste (no fim volta a pôr o idioma que tinham):
   - immitrip.com, sem sessão: o símbolo de idioma no ecrã de entrada mostra "Kiswahili"; ao
     escolhê-lo o ecrã fica em Kiswahili ("Ingia", "Fungua akaunti").
   - immitrip.com, com sessão: Definições › Idioma mostra "🇹🇿 Kiswahili"; o feed, as Definições e o
     Painel de Viagem ficam em Kiswahili e o Panfilo.ai abre em Kiswahili; a preferência fica guardada.
   - ads.immitrip.com e business.immitrip.com: o idioma → Kiswahili; os botões não saem do ecrã num
     telemóvel; o Panfilo.ai para negócio abre em Kiswahili.
   - Notificações: uma conta de teste em Kiswahili recebe "Mwandani mpya" quando alguém a segue.
   - Destinos: `/countries/pt` em Kiswahili mostra "Ureno", "Mwongozo wa vitendo" e o guia em
     Kiswahili ("Viza ya D7"); em inglês, francês e espanhol o guia está na língua do leitor.
   - Páginas institucionais (`/about`, `/platform`, `/investors`, `/terms`, `/privacy`, `/cookies`,
     `/accessibility`) em Kiswahili ("Kuhusu sisi", "Masharti ya Huduma"); nas outras quatro línguas,
     Sobre, Plataforma, Investidores e Acessibilidade dizem cinco línguas.
   - Pagamentos, transferências e planos: exatamente como antes desta publicação.

5. **Limites conhecidos (não são falhas)**: o texto que uma pessoa escreveu chega como foi escrito;
   as notificações escritas antes das migrações ficam na língua em que foram escritas; os alertas
   internos para administradores (pagamentos, fornecedor de vídeo) não fazem parte do catálogo; as
   capitais ficam com o nome internacional em Kiswahili.

6. **Se algo correr mal**: `wrangler rollback` e a publicação anterior do site retiram o Kiswahili do
   ecrã. As migrações já aplicadas podem ficar (são inofensivas sem o site); para desligar só as
   traduções das notificações: `alter table public.notifications disable trigger aa_notifications_localize`.
   Cada migração tem no cabeçalho o caminho de reversão completo (`business_rollback_20261106160000`,
   `platform_rollback_20261106170000`, `platform_rollback_20261106180000`).
