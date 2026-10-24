# Prompt de deploy — trabalho de 2026-10-22 (branch `claude/optimistic-faraday-us4nfd`)

Cole o texto abaixo no Claude Code da sua máquina, dentro da pasta do projeto, com o `wrangler`
já autenticado e o `.mcp.json` (token de gestão do Supabase) presente. Nada aqui pede tokens em
chat: as credenciais ficam na sua máquina.

---

Faz o deploy do trabalho do branch `claude/optimistic-faraday-us4nfd` para produção, nesta ordem,
e para em qualquer passo que falhe. Nunca me peças para colar tokens no chat.

**0. Pré-condições**
- `git fetch origin && git checkout claude/optimistic-faraday-us4nfd && git pull`. Se eu já tiver
  feito o merge para `main`, usa `main`. Confirma que `git log --oneline -8` mostra os commits
  "Panfilo.ai: lê os produtos do HIMMIH BUY…", "HIMMIH Business: … Relocação", "Panfilo.ai: sugere o
  especialista exato…", "Panfilo.ai: sugere o grupo exato…", "Vagas: remover o sistema de vagas
  externas…" e "Immitrip: Panfilo.ai com ferramentas tipadas…".
- `npm ci`, depois `npm run lint`, `npm run lint:worker`, `npm run security:check` e
  `VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=dummy npx vitest run`.
  Tudo verde antes de continuar.

**1. Base de dados — três migrações novas, todas aditivas, por esta ordem**
1. `supabase/migrations/20261022100000_immitrip_relocation_foundation.sql`
2. `supabase/migrations/20261022110000_himmih_business_relocation.sql`
3. `supabase/migrations/20261022120000_ai_subscription_stripe.sql`

- Primeiro ensaia cada uma em produção dentro de `BEGIN; … ROLLBACK;` (via a API de gestão do
  Supabase com o token do `.mcp.json`, como SQL do postgres). Mostra-me só o resultado (ok ou o
  erro), nunca o token.
- Corre as suites locais na base descartável: `bash supabase/tests/run_business_db_tests.sh` e
  `bash supabase/tests/run_relocation_db_tests.sh` (com `BUSINESS_TEST_DATABASE_URL` e
  `RELOCATION_TEST_DATABASE_URL` a apontar para um Postgres local descartável).
- Corre as suites contra a base viva que leem o `.mcp.json` (`supabase/tests/*.mjs`; cada uma
  corre em BEGIN … ROLLBACK): pelo menos `ai_turn_authorization.mjs`,
  `mentoring_sessions_authorization.mjs`, `scheduling_authorization.mjs`,
  `community_authorization.mjs` e `recommendations_authorization.mjs`.
- Só então aplica as três migrações, uma de cada vez, e confirma depois de cada uma:
  `select count(*) from public.official_sources` (47 linhas),
  `select value from public.business_settings where key = 'business.relocation.enabled'` (`false`),
  `select code, stripe_price_id from public.ai_plans` (todos `null`).

**2. Worker e site**
- `npm run cf:deploy` (corre o security:check, o build e o `wrangler deploy` do Worker `immigration`).
- `npm run pages:deploy` (o site, com o build de produção e as variáveis de produção).
- Não há segredos novos obrigatórios. Não definas preços do Stripe, não ligues
  `business.relocation.enabled`, não mudes `MENTORING_VIDEO`: tudo isso fica como está até eu decidir.

**3. Cache (opcional, mas recomendado)**
As listas em cache dos serviços e dos grupos ganharam colunas. Para o Panfilo as ler já, apaga as
chaves antigas da KV do Worker (binding `CACHE_KV` em `wrangler.worker.jsonc`):

```
npx wrangler kv key delete --config wrangler.worker.jsonc --binding CACHE_KV "himmi:v2:panfilo:services"
npx wrangler kv key delete --config wrangler.worker.jsonc --binding CACHE_KV "himmi:v2:panfilo:groups"
```

Se não apagares, renovam-se sozinhas quando o TTL expirar.

**4. Verificação em produção (com a minha conta)**
- `/my-journey?tab=relocation` (Painel de Viagem → Relocação; `/relocation` redireciona para lá):
  o painel abre; as ações rápidas "Empregos para mim", "Grupos para mim" e "Especialistas para mim"
  respondem (um resultado ou "nenhum", nunca um erro).
- O Painel de Viagem tem só dois chats: o Panfilo.ai (separador Início) e o simulador de entrevista.
  O cartão "Panfilo.ai no painel" da Relocação abre o chat do Início. Lá pergunta "Há um grupo de
  angolanos em Portugal? E um advogado da emigração?" e confirma que só sugere grupos e especialistas
  que existem, com links da plataforma. Pede "Adiciona uma tarefa para marcar a consulta" e confirma
  que aparece um cartão de confirmação e que nada é gravado antes de carregares em Confirmar.
- `/assessment` abre e a avaliação respeita a quota do plano gratuito (1 por mês).
- Uma página pública de vaga (`/jobs/<id>`) tem um `<script type="application/ld+json">` com
  `"@type": "JobPosting"`.
- No HIMMIH Business, em Administração → Definições, o produto aparece como "Relocação" e desligado.
- `/credits` não mostra o botão de pagamento por cartão dos planos (os preços não estão definidos).
- `wrangler tail` durante dois minutos: sem erros novos de `ai_tool_turn`, `panfilo_platform_*`
  ou `mentoring_upcoming`.

**5. Se algo correr mal**
- Worker: `wrangler rollback` para a versão anterior; Pages: repor o deployment anterior no
  painel. As migrações são aditivas e podem ficar; nada do que criam é lido sem o código novo.
- Diz-me exatamente o que falhou e em que passo; não tentes contornar o security gate nem os testes.

No fim, resume-me em cinco linhas o que foi feito, com as versões do Worker e do Pages publicadas.

---

# Prompt de deploy — trabalho de 2026-10-24 (Painel de Viagem, Panfilo.ai)

Pressupõe que o deploy de 2026-10-22 acima (as três migrações, o Worker e o site) já foi feito. Este
não tem migrações nem segredos novos: só o Worker e o site. Cole o texto abaixo no Claude Code da sua
máquina, dentro da pasta do projeto, com o `wrangler` já autenticado.

---

Faz o deploy do trabalho de 2026-10-24 do branch `claude/optimistic-faraday-us4nfd`, nesta ordem, e
para em qualquer passo que falhe. Nunca me peças para colar tokens no chat.

**0. Pré-condições**
- `git fetch origin && git checkout claude/optimistic-faraday-us4nfd && git pull`. `git log --oneline -6`
  mostra "Panfilo.ai: sugere sessões por vídeo…", "Painel de Viagem: cada coisa num só sítio…",
  "Painel de Viagem: um só chatbot (Panfilo.ai)…",
  "Painel de Viagem: a página /my-journey deixa de se chamar Minha Jornada" e "Minha Jornada:
  separador Relocação…".
- Confirma que as migrações de 2026-10-22 estão aplicadas:
  `select count(*) from public.official_sources` dá 47. Se não estiverem, faz primeiro o prompt de
  2026-10-22 acima.
- `npm ci`, `npm run lint`, `npm run lint:worker`, `npm run security:check` e
  `VITE_SUPABASE_URL=https://example.supabase.co VITE_SUPABASE_ANON_KEY=dummy npx vitest run`. Tudo verde.

**1. Worker e site (os dois são precisos: o chat, as marcações e o plano completo vêm do Worker)**
- `npm run cf:deploy` (Worker `immigration`).
- `npm run pages:deploy` (o site).
- Nada a mudar em segredos, flags ou base de dados.
- Opcional: a lista partilhada de serviços passou a guardar a descrição de cada serviço (para o
  Panfilo saber de que trata cada sessão por vídeo). Para a ler já, apaga a chave antiga; senão
  renova-se sozinha quando expirar:
  `npx wrangler kv key delete --config wrangler.worker.jsonc --binding CACHE_KV "himmi:v2:panfilo:services"`

**2. Verificação em produção (com a minha conta)**
- `/my-journey?tab=relocation` abre o separador Relocação. O Plano de ação mostra "Ver todas as
  tarefas (N)" e, ao carregar, todas as tarefas, as concluídas no fim. "Abrir documentos" abre o
  separador Documentos e "Ver despesas no Controlo Financeiro" abre o Controlo Financeiro (o endereço
  muda para `?tab=documents` / `?tab=financial`). Não há um segundo cartão de notificações nem uma
  segunda barra de etapas.
- O Controlo Financeiro mostra os valores na moeda do plano (euros num plano em EUR), não em US$.
- O separador "Mais" não tem lista de tarefas: tem um cartão "Abrir o plano de ação".
- No Início, o alerta diz "Tens N documentos pendentes no Nível 1." e abre o separador Documentos.
- No chat do Panfilo.ai (Início): "Há um grupo de angolanos em Portugal?" — o nome do grupo vem como
  link e abre a página do grupo. Depois "Quero marcar uma consulta com um advogado de emigração" —
  o Panfilo mostra serviços e horários reais e, quando escolheres um, um cartão "Marcação proposta"
  com serviço, especialista, hora, duração, preço e "Depois de confirmares, vês esta marcação em As
  minhas marcações" (link). Nada é marcado antes de Confirmar. Se fizeres a marcação de verdade,
  confirma que aparece em `/reservations` e cancela-a lá a seguir.
- Com um plano de trabalho (ou estudo), pergunta "Preciso de ajuda para me preparar" — o Panfilo
  sugere até 3 sessões por vídeo que existem na plataforma e encaixam no caso (cada título é link para
  a página onde se marca). Ao pedires para marcar uma, o cartão diz "Face-to-Face" e "Videochamada na
  HIMMIH… o botão Entrar aparece em As minhas marcações 10 minutos antes". Se as sessões por vídeo não
  estiverem abertas na plataforma, ele diz isso em vez de propor.
- `wrangler tail` durante dois minutos: nenhum `relocation_dashboard_failed` e nenhum erro novo nas
  linhas `ai_tool_turn` (uma por resposta do Panfilo que usou ferramentas).

**3. Se algo correr mal**
- Worker: `wrangler rollback`; Pages: repor o deployment anterior no painel. Não há migrações a
  desfazer. Diz-me exatamente o que falhou e em que passo.

No fim, resume-me em cinco linhas o que foi feito, com as versões do Worker e do Pages publicadas.
