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
  `select code, stripe_price_id from public.ai_plans` (todos `null`; verificação histórica: a coluna
  `stripe_price_id` foi retirada pela migração de contracção dos pagamentos por cartão, e hoje a
  verificação equivalente é `select card_mode from public.payment_settings` = `off`).

**2. Worker e site**
- `npm run cf:deploy` (corre o security:check, o build e o `wrangler deploy` do Worker `immigration`).
- `npm run pages:deploy` (o site, com o build de produção e as variáveis de produção).
- Não há segredos novos obrigatórios. Não ligues os pagamentos por cartão (o Stripe foi substituído
  pela HandyPay; a ordem de arranque está em `docs/runbooks/handypay.md`), não ligues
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

# Prompt de deploy — tudo o que foi feito em 2026-10-24 (Painel de Viagem, Panfilo.ai)

O que entra: o separador Relocação no Painel de Viagem; o novo nome "Painel de Viagem"; um só chatbot
(Panfilo.ai) mais o simulador de entrevista; cada coisa num só sítio com os separadores ligados; grupos
e itens reais clicáveis no chat; marcações pelo Panfilo com cartão de confirmação; sessões por vídeo
sugeridas pelo tipo de caso. O branch já inclui o `main` até `f77b50d` (perfil, especialista = perfil,
artigos, Gostar/Repostar), para o deploy não retirar nada do que está em produção.

Não há migrações novas de hoje nem segredos novos: só o Worker e o site. Cole o texto abaixo no Claude
Code da sua máquina, dentro da pasta do projeto, com o `wrangler` autenticado e o `.mcp.json` presente.

---

Faz o deploy do branch `claude/optimistic-faraday-us4nfd` para produção, nesta ordem, e para em
qualquer passo que falhe. Nunca me peças para colar tokens no chat e nunca mostres o token do `.mcp.json`.

**JÁ FEITO — NÃO REPETIR.** O trabalho foi feito e verificado numa sessão na nuvem, no commit
`5945f33` (os commits depois dele só mudam `docs/`). Não repitas nada disto:
- Não alteres código, não corrijas, não melhores nem reorganizes nada, não cries commits nem branches.
- Não faças merge do `main` (já foi feito: `5945f33` junta o `main` até `f77b50d`).
- Não voltes a correr `npm run lint`, `npm run lint:worker`, a suite de testes (`vitest`), o build de
  verificação nem testes no browser: já passaram nesse commit (lint e lint:worker sem erros,
  security:check com direct-DB 660/662, 5688 testes, build, 78 verificações no browser).
- Não revejas o código à procura de problemas nem expliques o que mudou: faz só os passos abaixo.
- O `security:check` e o build que o `cf:deploy` e o `pages:deploy` correm sozinhos fazem parte do
  deploy: deixa-os correr, não os corras à parte.

**0. Código (só confirmar)**
- `git fetch origin && git checkout claude/optimistic-faraday-us4nfd && git pull`, depois `npm ci`.
- `git diff --stat 5945f33 HEAD` só pode mostrar ficheiros em `docs/`. Se mostrar outra coisa, para e diz-me.
- `git log --oneline HEAD..origin/main` tem de vir vazio. Se não vier, o `main` andou depois de
  `f77b50d`: para e diz-me (não faças tu o merge; sem ele, o deploy apagava esse trabalho).

**1. Base de dados — só verificar, não aplicar nada**
Com a API de gestão do Supabase (token do `.mcp.json`), corre só leituras e mostra-me o resultado:
- Base de 2026-10-22 (o Painel de Viagem depende dela):
  `select count(*) from public.official_sources` → 47, e
  `select count(distinct proname) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('relocation_dashboard_v1', 'journey_plan_upsert', 'booking_menu', 'booking_create')` → 4.
  Se falhar, para: primeiro faz o prompt de 2026-10-22 deste ficheiro (as três migrações, com ensaio).
- Base do `main` (especialista = perfil, 2026-10-23):
  `select count(distinct proname) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('specialist_identity_of', 'user_follows_mirror_page', 'public_specialist_profile')` → 3.
  Se não der 3, para e diz-me: essas migrações são do trabalho do perfil e não são aplicadas por este prompt.

**2. Worker e site**
- `npm run cf:deploy` (Worker `immigration`).
- `npm run pages:deploy` (o site).
- Nada a mudar em segredos, flags (`MENTORING_VIDEO` fica como está) ou base de dados.
- Recomendado: a lista partilhada de serviços passou a guardar a descrição de cada serviço (o Panfilo
  usa-a para saber de que trata cada sessão por vídeo). Para a ler já, apaga a chave antiga; senão
  renova-se sozinha quando expirar:
  `npx wrangler kv key delete --config wrangler.worker.jsonc --binding CACHE_KV "himmi:v2:panfilo:services"`

**3. Verificação em produção (com a minha conta, num telemóvel e no computador)**
- A página `/my-journey` chama-se "Painel de Viagem" e tem o separador "Relocação" a seguir a "Início";
  `/relocation` leva para `/my-journey?tab=relocation`.
- Só há dois chats: o Panfilo.ai (Início) e o simulador de entrevista. O cartão do Panfilo na Relocação
  abre o chat do Início ("Resumo do dia" envia o resumo para a mesma conversa).
- Relocação: o Plano de ação tem "Ver todas as tarefas (N)" (as concluídas no fim, com Reabrir);
  "Abrir documentos" abre o separador Documentos e "Ver despesas no Controlo Financeiro" abre o
  Controlo Financeiro (o endereço muda para `?tab=documents` / `?tab=financial`). Não há segunda
  barra de etapas nem cartão de notificações.
- O Controlo Financeiro mostra os valores na moeda do plano (euros num plano em EUR), não em US$.
- O separador "Mais" não tem lista de tarefas: tem "Abrir o plano de ação".
- No Início, o alerta diz "Tens N documentos pendentes no Nível 1." e abre os Documentos.
- No chat: "Há um grupo de angolanos em Portugal?" — o nome do grupo é link e abre o grupo.
  "Quero marcar uma consulta com um advogado de emigração" — serviços e horários reais; ao escolher,
  o cartão "Marcação proposta" mostra serviço, especialista, hora, duração, preço e "Depois de
  confirmares, vês esta marcação em As minhas marcações" (link). Nada é marcado antes de Confirmar.
  Se marcares de verdade, confirma que aparece em `/reservations` e cancela-a lá.
- Com um plano de trabalho (ou estudo): "Preciso de ajuda para me preparar" — o Panfilo sugere até 3
  sessões por vídeo que existem e encaixam no caso (títulos com link). Ao marcar uma, o cartão diz
  "Face-to-Face" e "Videochamada na HIMMIH… o botão Entrar aparece em As minhas marcações".
- Do `main`, para confirmar que nada voltou atrás: o perfil de um especialista abre em `/profile/<id>`
  (e `/specialists/<id>` redireciona), um artigo abre em `/blog/<slug>`, e Gostar/Repostar/Guardar
  mexem em posts, Shorts e stories.
- `wrangler tail` durante dois minutos: nenhum `relocation_dashboard_failed` e nenhum erro novo nas
  linhas `ai_tool_turn`.

**4. Se algo correr mal**
- Worker: `wrangler rollback`; Pages: repor o deployment anterior no painel. Não há migrações a
  desfazer. Diz-me exatamente o que falhou e em que passo; não contornes o security gate nem os testes.

No fim, resume-me em cinco linhas o que foi feito, com as versões do Worker e do Pages publicadas.
