# Prompt de deploy — trabalho de 2026-10-29 e 2026-10-30 (branch `claude/optimistic-faraday-us4nfd`)

Cole o texto abaixo numa sessão da sua máquina, dentro da pasta do projeto, com o `wrangler`
já autenticado e o `.mcp.json` (token de gestão do Supabase) presente. Nada aqui pede tokens em
chat: as credenciais ficam na sua máquina. Este prompt continua o `02-deploy-prompt.md` (trabalho
até 2026-10-24).

---

Faz o deploy do trabalho do branch `claude/optimistic-faraday-us4nfd` para produção, nesta ordem,
e para em qualquer passo que falhe. Nunca me peças para colar tokens no chat.

**Já feito e verificado — não repitas.** Todas as funcionalidades abaixo estão implementadas,
testadas (6193 testes, lint, `security:check`, build) e vistas num browser real, e estão no branch.
Não reimplementes nem refaças nada disto: o teu trabalho é verificar, aplicar e publicar.

**0. Pré-condições**
- `git fetch origin && git checkout claude/optimistic-faraday-us4nfd && git pull`. O branch já
  contém o `main` (a 2026-10-30 `git log HEAD..origin/main` está vazio); se o `main` avançou, faz
  o merge dele para o branch e resolve conflitos antes de continuar. Se eu já tiver feito o merge
  para `main`, usa `main`.
- `npm ci`, depois `npm run lint`, `npm run lint:worker`, `npm run security:check` e
  `VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=dummy-anon-key npx vitest run`.
  Tudo verde antes de continuar.

**1. Base de dados — migrações novas desde o `02-deploy-prompt.md`, por esta ordem**
1. `20261024120000_short_reposts.sql`
2. `20261024140000_verified_specialist_reviews.sql`
3. `20261024160000_profiles_preferred_language_no_default.sql`
4. `20261024180000_ai_model_price_claude_haiku.sql`
5. `20261025100000_admin_dashboard_overview.sql`
6. `20261025110000_staff_console_actions.sql`
7. `20261025120000_journey_document_validated.sql`
8. `20261029100000_panfilo_mode.sql`
9. `20261029101000_panfilo_mode_intro.sql`
10. `20261030090000_feed_help_description.sql`

- As nove primeiras vieram de outras sessões: **antes de tudo, vê quais já estão aplicadas** em
  produção (`supabase_migrations.schema_migrations` ou os objetos que criam) e aplica só as que
  faltam, pela ordem. Não reapliques nenhuma.
- Cada uma: primeiro ensaia em produção dentro de `BEGIN; … ROLLBACK;` (API de gestão do Supabase
  com o token do `.mcp.json`, como SQL do postgres). Mostra-me só o resultado (ok ou o erro), nunca
  o token. Corre também as suites vivas que leem o `.mcp.json` (`supabase/tests/*.mjs`, cada uma
  em BEGIN … ROLLBACK) que digam respeito às migrações em causa, e `bash supabase/tests/run_platform_db_tests.sh`
  numa base descartável (`PLATFORM_TEST_DATABASE_URL` a terminar em `_test`).
- **Modo PANFILO.ai (8 e 9):** a plataforma continua **fechada** — não ligues o interruptor da
  plataforma. Só os especialistas verificados o podem usar quando eu o abrir.
- **A 10 (`feed_help_description`) é um patch no sítio** da função `get_cached_feed_page`: acrescenta
  `r.description` à lista `help`, só isso. Lê a definição em vigor, recusa-se (sem alterar nada) se a
  projeção não for a esperada, e não faz nada numa segunda execução. Ensaia-a em `BEGIN; … ROLLBACK;`
  e confirma que o ensaio imprime o aviso "already carries" só na segunda execução. Depois de a
  aplicar: `select jsonb_path_query_first(public.get_cached_feed_page(0, null), '$.help[0]')`
  tem uma chave `"description"` (ou é `null` se não houver pedidos publicados). O site novo
  funciona com ou sem ela (o card de ajuda comunitária só mostra o propósito quando existe).

**2. Worker e site**
- `npm run cf:deploy` (corre o `security:check`, o build e o `wrangler deploy` do Worker `immigration`).
- `npm run pages:deploy` (o site, com o build de produção e as variáveis de produção). O site leva
  244 ficheiros novos em `public/geo/v1/maps/` (mapas dos países, ~1,7 MB, cada visita só pede um)
  e usa os cabeçalhos `Cache-Control: immutable` de `/geo/*` que já existem em `public/_headers`.
- Não há segredos novos. Não ligues o interruptor do Modo PANFILO.ai, não ligues os pagamentos por
  cartão (a HandyPay substituiu o Stripe; `payment_settings.card_mode` fica `off`, ver
  `docs/runbooks/handypay.md`), não mudes `MENTORING_VIDEO`: tudo isso fica como está até eu decidir.

**3. Cache (opcional)**
A página do feed está em cache partilhada na KV do Worker (`CACHE_KV`, `cacheKeys.feedPage` em
`worker/cache/keys.ts`) e renova-se sozinha pelo TTL; se quiseres que a descrição dos pedidos de
ajuda chegue já ao feed, apaga as chaves `feedPage` dessa KV. Se não apagares, renova-se sozinha.

**4. Verificação em produção (com a minha conta, num telemóvel e num computador)**
- **Home/feed:** o botão "+" é grosso; abre com "Postar Story" e "Criar Publicação" lado a lado em
  cima; "Organizar o meu processo de viagem" (ou "Continuar a organizar o processo" se já falei com
  o Panfilo) abre o input do chat, rente à barra, com o avatar e o nome do Panfilo.ai à esquerda do
  microfone; ao abrir, os botões de cima recolhem; enviar leva ao chat em ecrã cheio com a minha
  mensagem. O feed não acaba (continua em voltas); depois de dois ecrãs de scroll e uma pausa
  aparece a seta no canto inferior direito, que leva ao topo. O card de jornada tem o desenho do
  post; os cards de evento e de ajuda comunitária mostram "Evento" / "Ajuda Comunitária" em negrito,
  o título, o propósito e a localização completa; os posts com várias páginas não têm a barra fina
  no topo.
- **Chats do Panfilo.ai** (Painel de Viagem → Início, e o simulador em Preparação): cabeçalho com o
  nome ao centro, avatar do retrato escolhido por cima de cada resposta, copiar/ler/estrela, linha
  azul "a escrever", caixa com a linha de uso da sessão (de azul a vermelho) e enviar azul.
- **Destinos** (`/countries`): 244 países por continente com bandeira redonda; abrir um país
  (`/countries/pt`) mostra o mapa, os dados, os acordos, o guia (nos 40 com guia), as recomendações
  que abrem e fecham, as fontes e o separador **Comunidade** com os grupos do país e o líder
  nacional. Na página **Comunidade**, tocar num país abre essa página, já no separador Comunidade.
- **Resto:** perfil com cartaz por defeito do Canvas e grelha de posts/Shorts; serviços em lista;
  Pesquisar e Empregos com o campo de pesquisa em pílula, sem contorno; CV sem imprimir; HIMMIH BUY com "Minhas compras" no
  carrinho, foto inteira e produtos semelhantes; Mensagens sem as linhas claras nas bordas.
- `wrangler tail` durante dois minutos: sem erros novos.

**5. Se algo correr mal**
- Worker: `wrangler rollback` para a versão anterior; Pages: repor o deployment anterior no painel.
  As migrações são aditivas e podem ficar; o patch da 10 não é lido pelo site antigo.
- Diz-me exatamente o que falhou e em que passo; não tentes contornar o security gate nem os testes.
