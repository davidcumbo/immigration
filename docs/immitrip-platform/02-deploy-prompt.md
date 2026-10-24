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
