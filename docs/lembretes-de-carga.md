# Lembretes de carga

Tudo o que foi **desenhado, medido e deliberadamente adiado** até a carga real o justificar.
Cada item diz porque espera, **quando fazer** (um gatilho que se mede) e o essencial do desenho,
para não ter de ser redescoberto. Escrito a 2026-10-09, com 28 perfis e uma base de dados a
0,67 % de um núcleo.

> Os limiares dos gatilhos são uma proposta de engenharia, não uma medição: ajustem-se quando
> houver tráfego real para os calibrar. As medições citadas são de produção e têm data.

## Como medir antes de decidir

- **Taxa actual, nunca contadores acumulados.** Duas fotografias de
  `extensions.pg_stat_statements` (`calls`, `total_exec_time`) separadas por um intervalo
  conhecido; a diferença dividida pelo intervalo é o custo de agora. Os contadores desde o
  último reinício misturam meses de comportamento antigo (a 2026-10-09 o 1.º consumidor
  acumulado não era o 1.º actual).
- **Custo a quente vs a frio.** O `min` de `pg_stat_statements` é um retorno precoce, não o custo
  a quente, e a média mistura ligações frias. Medir N chamadas seguidas na mesma transacção,
  como um membro real (`set_config('request.jwt.claims', …, true)`), num bloco
  `do $do$ … $do$` que termina com `raise exception 'RESULTS%', out;`: a excepção desfaz tudo o
  que a função escreveu e os tempos voltam na mensagem de erro da Management API. A 1.ª chamada
  é a fria; as seguintes, a quente.
- **Pedidos por minuto no Worker:** Analytics Engine `himmih_api`, agrupado por
  `toStartOfMinute(timestamp)`, rota (`blob1`) e estado (`double2`).
- **Ligações:** `select usename, state, count(*) from pg_stat_activity group by 1, 2` (limite: 60).
- **Cache:** `select sum(blks_hit)::float / nullif(sum(blks_hit) + sum(blks_read), 0) from pg_stat_database`.

## 1. A instância da base de dados

**Hoje:** Supabase Micro — 1 GB de RAM, 2 núcleos partilhados, 60 ligações,
`shared_buffers` 256 MB, base com ~85 MB (cabe toda em cache, acerto 100 %). Joelho medido do
caminho de leitura: **200–300 pedidos/s** (teste de carga 2026-10-05).

**Porque espera:** é mudança de configuração, não de código, e custa dinheiro todos os meses.

**Fazer quando** (qualquer um):
- CPU > 50 % durante 15 min nas horas de ponta;
- taxa de acerto da cache < 99 %, ou base > ~200 MB (o conjunto de trabalho deixa de caber);
- ligações em uso > 40 de 60 de forma sustentada;
- p95 das 10 funções mais pesadas a duplicar.

**O quê:** subir de tamanho até o conjunto de trabalho caber em RAM; para uma rede social,
**réplicas de leitura** (≈95 % do tráfego é leitura). Com um milhão de utilizadores os dados
passam a 1,5–3 GB — é aí que a Micro trava, por memória e ligações, não por CPU.

**Não confundir:** o Hyperdrive **não levanta o tecto** (medido: zero pedidos/s a mais, +200 ms
por chamada). O valor dele é a firewall fechada.

## 2. `rec_recommend` na borda (sugestões de pessoas e comunidades)

**Hoje:** ~215 chamadas/dia, média 74 ms, ≈16 s de base de dados por dia. Os 74 ms **não vêm de
nenhuma tabela**: ligações frias (+21–26 ms, desaparecem com tráfego) e uma fila por visitante no
limitador (o `rec_rate_limit` grava antes do ranking e segura a linha até ao fim). A quente:
pessoas 6–10 ms, **comunidades 26–30 ms**, stories 3–5 ms.

**Porque espera:** com 28 perfis e 393 comunidades não há trabalho partilhado para pôr em cache.

**Fazer quando:** candidatos (perfis ou comunidades) > ~5 000, **ou** chamadas a
`rec_recommend` > ~10/s nas horas de ponta, **ou** > 20 % do tempo da base a quente.

**Desenho verificado** (2 revisões adversariais, nenhuma fuga entre visitantes): pools
partilhados só do servidor (`feed_pool_people`, `feed_pool_communities`), vector do visitante em
cache (10 min), ranking em TypeScript no Worker, e **uma** leitura viva e STABLE por pedido
(`rec_rail_viewer`: bloqueios, silenciados, "não me interessa", fadiga, opt-out, contagens
sociais). **Obrigatório antes de ligar:**
- ordem total em todo o lado — `id` como última chave (hoje 391 das 393 comunidades empatam em
  (membros, data): a ordem actual NÃO é determinística);
- a guarda nunca é parcial: > 400 ids → NULL → 404; devolve quantos ids avaliou;
- exclusões por UNIÃO (vector ∪ guarda), nunca substituição;
- opt-out "usar a minha actividade" com efeito imediato (a guarda devolve `use_activity` e o
  `updated_at` das preferências; se forem mais recentes que o vector, relê-lo);
- moderação fresca: `feed_notify_edge` em `profiles` (ban, estado, desactivação, nome/foto,
  DELETE) e `community_groups`, senão uma conta banida continua sugerida até 5 min + 60 s;
- lista fechada de campos no display (os pools trazem campos que o SQL nunca devolve);
- razões de pessoas só com `personalized`; stories FORA da 1.ª fase;
- limitador ausente ou a falhar → 404 (não copiar o `if (env.HOME_RATE_LIMIT)` + `catch {}` de
  `worker/feed/api.ts`); o modo sombra valida positivamente a resposta do `rec_recommend`.

**Pode fazer-se já, sem esperar:** o limitador com pré-verificação + incremento no FIM (acaba com
a fila); `rec_classify_pending` para o tick dos `DB_JOBS`.

**Feito (2026-10-09, migração 20261009250000):** o desempate por `id` — ordem total no pool, na
página e no `jsonb_agg` de `rec_surface_people` e `rec_surface_communities` (provado: o mesmo
pedido devolve o mesmo JSON, `supabase/tests/rec_profile_signals.mjs`); e o arranque frio do país
em `rec_viewer_profile` passou a ler o código ISO do perfil em vez de percorrer os 244 nomes com
`paths_normalize_text` (1,93 ms → 0,05 ms por chamada, em cada pedido de carril de quem tem país e
ainda não tem país aprendido).

**Sinais de lugar e o pool de pessoas (passo 4, 20261009250000).** Origem, cidade, diáspora e
destino só são comparados dentro do pool de `rec_surface_people` — os **300 perfis mais recentes**
(`limits.candidate_pool`). Com 28 perfis o pool é toda a gente; acima disso, um compatriota na
mesma cidade que se registou antes dos 300 mais recentes deixa de ser visto.
- **Fazer quando:** perfis activos > `candidate_pool` (300) — ou já no desenho da borda acima.
- **O quê:** juntar ao pool um sub-pool limitado por correspondência (≤ 100 por sinal, por ordem
  de `created_at`), com índices PARCIAIS (`WHERE … IS NOT NULL`) em `origin_country_code`,
  `current_city_id` e `destination_country_code` — só pesam nos perfis que preencheram o campo.
  No desenho da borda, o vector do visitante já leva os seus códigos (`viewerOriginCode`,
  `viewerCityId`, `viewerCountryCode`, `viewerDestinationCode`).
- **Comunidades:** o pool ordena primeiro os grupos da origem do visitante e os do país onde vive
  ou para onde vai (`community_groups.origin_country_code` / `host_country_code`, 20261009245000),
  sobre um scan de todos os grupos que já existia. Acima de ~5 000 grupos, índice em
  `(origin_country_code)` e em `(host_country_code)` e sub-pool como nas pessoas.

## 3. Shorts "Para ti" na borda

**Hoje:** 29 Shorts elegíveis; a quente 14 ms por chamada.

**Porque espera:** para manter paridade, a leitura por pedido teria de reler ao vivo quase todos
os candidatos (qualidade, impressões, fase de exploração, 5 contadores, autor, visibilidade) —
quase todo o trabalho da função, ainda no Postgres — e a borda acrescenta escritas do limitador,
releituras do vector depois de cada gosto e tempestades de fallback.

**Fazer quando:** Shorts elegíveis > ~2 000 **e** chamadas a `shorts_for_you_feed` > ~5/s.

**Obrigatório:** penalizações por visitante E por Short vindas de `short_user_signals`
(impressões, completado); tópicos nas linhas do pool + peso de país; `exploration_stages` como
array jsonb; o limite por página FILTRA (não despromove); `exclude` antes do corte 250/150;
overlay positivo que recusa em vez de cortar; contadores vivos; guarda md5 de deriva por pedido;
ligação ao uid; interruptor em KV; pool top-N indexado; namespace de limite novo.

**Ficam directos (decidido, com números):** `shorts_browse_feed`, "a seguir" e
`shorts_get_one`. A correcção real do browse, quando a tabela crescer (> ~5 000 linhas ou p95
> 50 ms), é um índice em `published_at`.

## 4. Verificação de sessão: `AUTH_REMOTE_CHECK` de `shared` para `local`

**Hoje:** `shared` — uma chamada ao Auth por sessão activa por minuto, partilhada por todos os
isolates via KV. No modelo dos 5 M, a confirmação de sessão era o **maior custo restante** da
base de dados.

**Pedidos simultâneos (2026-10-10):** o KV só serve depois de alguém acabar de confirmar, e uma
página abre vários pedidos ao Worker ao mesmo tempo. A 2026-10-09, 90 das 230 confirmações do
Worker (39 %) chegaram a < 100 ms de outra do mesmo membro, no mesmo colo (mediana 1 ms; um grupo
de 45). Agora, num isolate, os pedidos com o mesmo token esperam pela mesma confirmação
(`authInFlight` em `worker/index.ts`): até −90 confirmações/dia (−450 instruções) a esse tráfego —
"até" porque pedidos em isolates diferentes ainda confirmam cada um. Quem espera fá-lo no máximo
3 s; depois confirma sozinho (medido no workerd: se o pedido que começou a confirmação morrer com
a chamada ao Auth pendente, essa chamada é cancelada e nunca responde).

**Porque espera:** `local` aceita um token com assinatura ES256 e validade correctas sem chamada
remota; um ban ou uma sessão revogada passa a valer só no próximo refresh do token (≤ 1 h) em
vez de ≤ 1 min. É a mesma exposição que as leituras directas do browser ao PostgREST já têm, mas
é uma troca de segurança e hoje não poupa nada.

**Fazer quando:** confirmações ao Auth > ~50/s, ou consultas do esquema `auth` > 10 % do tempo
da base. Rotas que gastam dinheiro ou armazenamento mantêm a verificação remota em qualquer modo.

## 5. Caminho de escrita

**Hoje (36 dias):** escritas ≈ 16 % do tempo de base de dados da aplicação, contando as RPC que
escrevem. As mais caras: `INSERT turismo_posts` 84 ms, `INSERT posts` 43–80 ms (8 gatilhos),
`UPDATE profiles` 21–35 ms. Projecção a 1 M activos/dia: ~82 escritas/s e 0,58 núcleos na ponta.

**Fazer quando:** escritas > ~20/s na ponta, ou um tipo de escrita > 5 % do tempo da base.

**O quê:**
- o custo está nos **gatilhos** (cada tabela tem o de segurança de texto; `posts` tem 8) —
  `EXPLAIN ANALYZE` do INSERT antes de mexer;
- `increment_turismo_views` **NÃO precisa de fila** (medido 2026-10-09): a média de 36 ms é a
  ligação fria — 1.ª chamada 166 ms, depois 0,8–2,5 ms; a vista do próprio autor 0,4 ms. Só se
  houver > ~50 chamadas/s passa para a fila, no molde do pipeline de engagement dos Shorts (0,053
  chamadas por Short em vez de 1). Ajuste barato quando calhar: ~93 % das suas reescritas da
  story não mudam o contador (2 505 reescritas para 173 vistas novas) — escrever só
  `where views_count is distinct from <recontagem>`;
- `rec_record_events`: o grosso já saiu (decaimento preguiçoso, migração 20261009230000:
  18,5 → 8–9 ms a quente). Sobra calcular `v_new_entity` só quando o peso ≠ 0, e o limitador.

## 6. Índices

**Hoje:** tabelas de 4 a 120 linhas; as leituras sequenciais estão CERTAS a este tamanho — não
acrescentar índices. O contrário pesa: `saved_items` tem 19 índices para 21 linhas e `profiles`
12 para 28, e cada um custa em cada escrita.

**Fazer quando:** uma tabela passar ~10 000 linhas, ou uma consulta quente ficar > 20 ms a quente.
Repetir então a auditoria de leituras sequenciais e retirar os índices redundantes.

## 7. Estruturas Redis do visitante (`FEED_FOLLOWING_LIST`)

**Hoje:** desligado. O Upstash por REST mediu 400–700 ms a partir do Worker (base anterior).

**Fazer quando:** o pool partilhado de posts (400) começar a envelhecer conteúdo de contas
seguidas antes de ser visto — e só depois de medir a latência da base Global em eu-west-1.

## 8. Ligações frias e reinícios do PostgREST

**Hoje:** a pouco tráfego, cada rajada de pedidos abre ligações novas (visto ao vivo: 4 ligações
do PostgREST com 85 s, cada uma usada uma única vez) e cada chamada paga a compilação do plpgsql e
o planeamento: `rec_recommend` +21–26 ms, `rec_record_events` 95–172 ms a frio contra 8–9 a
quente, `increment_turismo_views` 166 ms contra < 1. **As médias de `pg_stat_statements` destas
funções são sobretudo este custo, não trabalho.** O PostgREST também recarrega o esquema ~53
vezes/dia (reinícios, não migrações).

**Porque espera:** com tráfego as ligações ficam quentes e o custo some-se. Se os reinícios
continuarem com carga, é caso para o suporte do Supabase ou uma instância maior.

## 9. Testar a escala

- Nunca semear um milhão de perfis em produção (entram na pesquisa, nas sugestões, recebem
  carteiras e emails). Medido: 299 utilizadores/s, 1,5–3 GB. Usar um branch ou projecto
  descartável com `scripts/load/seed-profiles.mjs`.
- O hub de chat nunca foi testado com carga: precisa de staging pago.
- O novo limite de telemetria dos Shorts (namespace 7303, 40/60 s) está por provar: confirmar no
  primeiro minuto real com > 12 pedidos e 0 rejeitados.

## 10. A página da organização (`GET /api/org/page`)

**Hoje:** uma chamada a `org_public_page` por página aberta (e por cada "Ver mais"), feita pelo
Worker como o visitante: perfil, factos, categorias, 24 produtos e as vagas. Nada vai para uma
cache partilhada, porque a resposta traz `is_mine` e `viewer_is_member`. A resposta segue como
`private, max-age=30`, com limite de 60/min e 900/h por conta.

**Fazer quando:** a rota passar de ~5 pedidos/s sustentados, ou `org_public_page` entrar no top 10
de `pg_stat_statements`. Como: separar a parte igual para todos (perfil, factos, categorias e a
primeira página de produtos sem `is_mine`) numa entrada KV por organização, com TTL curto e
invalidação nas escritas do Business, da parte do visitante (`business_member_role`), uma chamada
barata.

## 11. Configuração pela borda (`GET /api/config/bundle`) — desligada

**Estado (2026-10-10): `CONFIG_BUNDLE` = `"off"`, porque ligada custa mais à base.** A rota serve
`rec`, `paths` e `shorts` chamando **as mesmas funções** com o token do membro (as mesmas
instruções que o pedido directo do browser) e o contacto de suporte a partir de colo → KV
(≤ 300 s). Mas confirma o token no Supabase Auth (`getUserId`), e o pedido directo não confirmava:
cada confirmação é um `GET /auth/v1/user` = **5 instruções** (sessions, mfa_amr_claims,
mfa_factors, identities, users; 0,39 ms em média em `pg_stat_statements` desde 2026-09-02). Um
pedido PostgREST de configuração são 4 (BEGIN, set_config, a função, COMMIT); Home `{rec}` 3,62 ms
a frio / 0,133 ms a quente (transacção abortada, ao nível do pedido, mediana de 6 ligações novas).

**No Worker real** (`worker/configBundleAuth.test.ts`, e uma medição temporária contra o
`worker/index.ts` de produção 009c93aa; modo `shared`, Auth a responder em 30 ms; instruções =
5 por confirmação + 4 por leitura de configuração):

| Caso | antes (produção) | depois, off | depois, on |
|---|---|---|---|
| Abrir a Home com o token por confirmar (agregador + barra lateral + config) | 2 Auth + 1 leitura = 14 | 1 + 1 = 9 | 1 + 1 = 9 |
| Abrir a Home com o token confirmado no último minuto | 0 + 1 = 4 | 4 | 4 |
| Uma leitura de configuração sozinha (nada mais no Worker nesse minuto) | 0 + 1 = 4 | 4 | 1 + 1 = 9 |
| O agregador num isolate e a configuração noutro, ao mesmo tempo | — | — | 2 Auth |

A descida de 14 para 9 vem da confirmação partilhada (§ 4), não da rota: desligada é igual.

**No tráfego real de 2026-10-09** (logs da plataforma, só leitura): 3 membros, 301 minutos de app
aberta (`session_pulse`), 138 leituras de configuração (rec 74, paths 41, shorts 18, suporte 5) e
230 confirmações do Worker, 90 delas a < 100 ms de outra do mesmo membro, no mesmo colo. Cada
leitura de configuração contra as confirmações do Worker do mesmo membro: 71 tinham uma no minuto
anterior (grátis), 58 saíram no mesmo segundo que outros pedidos ao Worker (grátis no mesmo
isolate, +1 confirmação em isolates diferentes), 7 vieram pouco antes de uma (≈ neutro, até +1) e
2 não tinham nenhuma a ± 60 s (+1 cada). O suporte partilhado acertaria no máximo 1 vez.

Por membro-hora (× 60/301):
- **antes:** Auth 45,8 × 5 = 229 + configuração 27,5 × 4 = 110 → **339 instruções**;
- **depois, off:** a confirmação partilhada tira 0–17,9 confirmações (0 se nenhum par cair no
  mesmo isolate, 17,9 se todos caírem) → **249–339**;
- **depois, on:** o mesmo **+0,4 a +13,4 confirmações** (+2 a +67 instruções) e −0,2 leituras do
  suporte (−0,8) → **+1,2 a +66 instruções por membro-hora acima de off. Nunca menos.**

**Enquanto off:** a rota responde 404 CONFIG_BUNDLE_OFF **antes** de confirmar o token (0 Auth,
0 base). O cliente, depois desse 404, usa as RPC directas e volta a perguntar no máximo de 10 em
10 minutos por separador — uma Pages Function, o limitador por IP (Durable Object) e uma invocação
do Worker de cada vez, nada no Supabase — e a primeira leitura de configuração de cada carregamento
espera essa ida e volta antes da RPC directa.

**Ligar só quando** uma leitura pela rota custar menos do que a directa, medido outra vez: o
Lembrete B, ou a confirmação deixar de ser paga por estas leituras. **Não compensa** guardar a parte
por visitante (por id verificado): a aba já a guarda durante o staleTime (5 min rec e Shorts,
1 min paths), por isso só acertaria em recarregamentos e noutras abas; `rec_get_config` traz
`personalizationAllowed` e `learning` (escolhas de privacidade, gravadas pelo browser directamente no
PostgREST, sem passar pelo Worker que teria de apagar a entrada) e `shorts_get_config` traz
`publishable_pages` e `can_moderate` (autorização) — guardá-los atrasava uma desactivação da
personalização ou uma revogação, para poupar no máximo umas dezenas de instruções por dia. Também não
se calcula na borda: precisa de `is_admin`, das preferências e do `hashtextextended` do Postgres
para o balde do rollout. **Opção que precisa do "sim" do dono:** aceitar o token só pela assinatura
ES256 verificada no Worker, nesta rota de leitura (a mesma segurança da leitura directa ao PostgREST
que substitui; o PostgREST volta a verificar o token em `rec`, `paths` e `shorts`) — afasta-se do
padrão `getUserId`.

**Não repropor sem nova medição:** uma função única que compunha as partes
(`config_viewer_bundle(p_parts)`) custou **mais** em todos os caminhos — Home 4,65 / 0,176 ms,
`{paths}` 3,48 / 0,129 contra 2,43 / 0,094, e até `rec+paths` num só pedido 5,78 / 0,246 contra
5,44 / 0,240 em dois: o `json_to_record` do corpo e a moldura plpgsql custam mais do que o pedido
que poupam. Também não compensa uma cache por visitante da configuração: uma falha custa a mesma
chamada, e uma preferência mudada noutro aparelho passaria a demorar o TTL a valer.

**Lembrete A — avalanche na chave partilhada.** O KV não tem lock: quando a chave do suporte expira,
cada colo que falha chama `support_contact_id` e grava a mesma chave (limite do KV: 1 escrita/s
por chave). **Fazer quando:** chamadas a `support_contact_id` vindas do Worker > ~1/s, ou erros
429 do KV nessa chave. **O quê:** servir o valor expirado enquanto um único isolate o refresca
(um lock no Durable Object, ou o refresh num cron).

**Lembrete B — a configuração da Home dentro da resposta do agregador.** ~75 % das leituras de
configuração são o `rec_get_config` da Home, e `GET /api/home/page` já faz uma chamada por
visitante. **Fazer quando:** `rec_get_config` > ~20 chamadas/s nas horas de ponta, ou > 5 % do
tempo da base a quente. **O quê:** juntar `rec_get_config()` à chamada por visitante do agregador
(uma instrução em vez de duas) e semear a query `recommendations.config` com a resposta. Atenção:
`homeFeedSessions` decide o caminho do feed — medir a ordem em que a Home precisa dele.

## 12. Marcações: horários livres (`booking_slots_shared`) e listas (`booking_list`)

**Hoje (desenho de 2026-10-16, ainda sem tráfego):** os horários livres de um serviço chegam pela
rota `GET /api/bookings/slots` (`worker/bookings/api.ts`): uma entrada KV partilhada por
serviço-semana (60 s) e, quando falha, `booking_slots_shared` — uma só consulta set-based (dias ×
regras × passos, um anti-join às marcações pelo índice `bookings_open_business_starts_idx`) — pelo
semáforo de leituras partilhadas (3 em voo, 24 em fila; fila cheia = 503, nunca uma semana vazia).
Nenhuma leitura de horários por visitante chega ao Postgres. As listas ("As minhas marcações",
Agenda) são `booking_list` por visitante, página a página por cursor, no máximo 100 linhas.

**Porque espera:** com 17 marcações e 8 serviços, gerar a semana no momento custa menos do que
manter uma tabela pré-calculada e as invalidações de que ela precisaria.

**Fazer quando:**
- `booking_slots_shared` > 5 chamadas/s sustentadas, ou p95 > 20 ms → **pré-calcular** a
  disponibilidade por serviço-semana numa tabela, refrescada a cada mudança de marcação (criar,
  decidir, cancelar, expirar) e de horário (`availability_save`) ou de serviço (`service_save`); a
  rota passa a ler essa tabela em vez do gerador.
- `booking_list` p95 > 20 ms → índices de cobertura para os âmbitos mais lidos (cliente
  `upcoming`, especialista `requests` e `upcoming`), ou passá-la para trás de uma rota do Worker.

**Como medir:** `pg_stat_statements` para as duas funções (taxa actual, ver acima); no Worker, as
linhas `cache` com `resource: "booking_slots"` (hit/miss) e `shared_read_rpc` com
`function: "booking_slots_shared"` (`queued_ms`, `upstream_ms`); os 503 da rota em `himmih_api`.

## 13. Especialista = perfil: a fase de contrato (os leitores ainda leem o espelho)

**Hoje (2026-10-23, migrações `20261023100000/101000/102000`):** uma pessoa é um perfil. A
identidade da página de especialista (`business_profiles.business_name`, `name`, `logo_url`,
`cover_url`, `cover_background_id`, `bio`) é um **espelho** do perfil do dono, mantido pelo trigger
`profiles_mirror_specialist_identity`; a guarda `business_profiles_identity_guard` recusa escritas
directas. `business_followers` é um espelho unidireccional de `user_follows`
(`user_follows_mirror_page`, `business_profiles_mirror_followers`). Os ~38 leitores vivos
(`feed_hydrate_posts`, `get_cached_feed_page`, `search_project_entity`, `search_hydrate_v1`, as
`shorts_*`, `rec_surface_specialists`, `booking_*`, `mentoring_*`, `render_notification_email`,
`get_cached_business_suggestions`, o cabeçalho do Hub, os directórios, o rail da Home) continuam a
ler `coalesce(business_name, name)` / `logo_url` — e mostram a pessoa, porque o espelho é a pessoa.
`/specialists/<id>` é só uma redirecção para `/profile/<dono>`; o SQL ainda gera ligações
`/specialists/<id>` (`moderate_business`, `moderate_service`, moderação de menus,
`search_project_entity`, `search_hydrate_v1`, `get_cached_short_hub`).

**Porque espera:** reescrever ~25 corpos vivos (cinco feeds de Shorts são `RETURNS TABLE` com 30
colunas fixas; `search_project_entity`, `search_hydrate_v1`, `render_notification_email` e
`rec_viewer_profile` foram redefinidas 4–7 vezes, com drift vivo documentado) na mesma entrega da
fusão da interface era onde a fusão correria mal. O espelho custa um UPDATE por edição de perfil
de um especialista (índice único parcial em `owner_id`; 9 linhas hoje).

**Fazer quando:** uma semana de `himmih_api` (Analytics Engine) sem nenhum pedido a
`/specialists/<uuid>` (a redirecção), **e** a próxima alteração que tenha de tocar num desses
leitores; ou de imediato se `select count(*) from business_followers bf join business_profiles bp
on bp.id = bf.business_id left join user_follows uf on uf.follower_id = bf.user_id and
uf.followed_id = bp.owner_id where uf.follower_id is null` deixar de dar 0 (o espelho divergiu).

**O quê (uma migração de contrato, por áreas, cada corpo re-puxado de `pg_get_functiondef`):**
- os leitores passam a `profiles` (`join profiles p on p.id = b.owner_id`, nome = `p.full_name`,
  foto = `p.avatar_url`) e as ligações geradas em SQL passam a `/profile/<owner_id>`;
- caem as colunas-espelho de `business_profiles`, os dois triggers de identidade e a guarda;
- caem `business_followers`, `followers_count`, os dois triggers de espelho,
  `feed_follower_count('business')` e o ramo `business` do fan-out (`worker/events/fanout.ts`),
  `rec_viewer_profile.followedBusinesses` passa a derivar de `user_follows`;
- caem `posts.business_id` e `direct_messages.business_id` (+ `supportsBusiness` no Worker,
  `src/lib/messagePayload.ts`, `DIRECT_MESSAGE_COLUMNS`, `inboxSummary.businessId`, o parâmetro
  `businessId` de `messageApi.sendDirect`), `public_business_profile`, `GET /api/business/suggestions`
  + `worker/cache/businessSuggestions.ts`, as colunas `page_name`/`page_logo_url` dos RPCs de Shorts
  (ou passam a vir de `profiles`), e as tabelas de cópia de segurança `*_20261023`;
- as ferramentas do Panfilo que chegaram com a fusão de `origin/main` 763ada58 (Panfilo.ai tipado),
  escritas sobre o modelo antigo e certas hoje pelo espelho e pela redirecção:
  `worker/ai/tools/registry.ts` (ligações `/specialists/${id}` e `/specialists/${id}?tab=services`;
  a selecção `business:business_profiles(name,business_name)` das reservas),
  `worker/specialists/matching.ts` (`row.business_name`) e `worker/cache/panfiloPlatform.ts`
  (`business_name` no catálogo) passam a `/profile/<owner_id>` e a `profiles.full_name`;
- documentos a actualizar então: `docs/phase5-mutation-invalidation-map.md:117`,
  `docs/himmih-business.md:39`, `docs/recommendation-engine.md:109-114`,
  `docs/phase8-performance-optimization.md:92,99`, `docs/runbooks/mentoring-video.md:3-5`.

**Como medir:** os pedidos a `/specialists/` em `himmih_api` por dia; a consulta de divergência
acima; `pg_stat_statements` dos leitores antes e depois (a junção a `profiles` substitui a leitura
das colunas-espelho, custo igual a quente).

## 14. Assistente de IA (Panfilo): capacidade dos fornecedores e o custo de cada turno

**O incidente (2026-10-24 09:11 UTC):** a ronda de ferramentas esperou 12 s pelo primeiro byte do
GLM-5.3, a cadeia da resposta voltou a pedir o **mesmo** GLM-5.3 (mais 12 s), e o browser — que não
recebia nada até um fornecedor responder — desistiu aos 20 s. O turno morreu com o bloqueio (120 s)
e a reserva de créditos (12 unidades, que expirariam cobradas) presos: cada "Tentar novamente" deu
409. Nos três dias anteriores não houve nenhuma troca de fornecedor; foi um único primeiro byte
lento que o desenho transformou em falha.

**Hoje (desde a correcção de 2026-10-24):**
- a stream abre logo depois da reserva e o servidor escreve um byte pelo menos a cada 5 s durante
  todo o turno (ferramentas, fallbacks, raciocínio silencioso, gravação); um fornecedor calado a
  meio da resposta é terminado pelo servidor (20 s), com um erro que a página trata;
- disjuntor por fornecedor, em memória por isolado (`worker/ai/providerHealth.ts`): quem acabou
  de falhar é tentado em último lugar (15 s, a dobrar até 120 s; o `Retry-After` de um 429 manda
  se for maior) — nunca é retirado da cadeia; `rejectIfBusy` no Workers AI (um modelo ocupado
  responde 429/3040 logo, em vez de prender o turno na fila); qualquer resposta que não seja 2xx
  passa ao fornecedor seguinte; o último recurso é o GLM-4.7 directo no Workers AI, sem o AI
  Gateway e disposto a esperar;
- bloqueio de 30 s renovado a cada 10 s; reserva registada com o bloqueio e devolvida pelo turno
  seguinte se o Worker morreu antes de a liquidar; resposta sem palavras não é cobrada; pergunta
  repetida com o mesmo `clientMessageId` recebe a resposta guardada, sem modelo nem dinheiro;
- prazos: contexto do turno 15 s, início da resposta 90 s, cada ferramenta 10 s (as de uma ronda
  correm em paralelo), cada chamada ao objecto do membro 8 s.

**Os tectos reais (documentação da Cloudflare, 2026-10-24):**
- `@cf/zai-org/glm-5.3-flash` é um modelo "Paid access required": **20 pedidos/min por conta**
  (facturação normal), **50/min** com créditos pré-pagos do AI Gateway em Unified Billing. Um turno
  do painel faz 1 chamada sem ferramentas e 2–4 com ferramentas: **≈ 5–20 turnos/min na plataforma
  inteira** antes de o modelo principal responder 429.
- `@cf/zai-org/glm-4.7-flash`: 300 pedidos/min (o tecto por defeito de geração de texto).
- Segundo nível de reserva (`google-ai-studio/gemini-2.5-flash`, chave guardada no gateway) e
  terceiro (`gpt-4.1-mini`, chave da Worker): os tectos são os do escalão de cada conta — não verificados.
  A nota F8 de 2026-10-05 dá o `gemini-2.5-flash` como possivelmente retirado.
- Por turno do painel, além do modelo: ~6–10 chamadas ao Postgres (`ai_begin_turn`,
  `ai_settle_turn`, `log_ai_instruction_usage`, `relocation_dashboard_v1`, perfil, documentos,
  cérebro) e 3–5 ao objecto do membro (begin, reserved, renew, finish).

**100 000 membros a usar a IA ao mesmo tempo** (pedido do dono, 2026-10-24): com uma mensagem por
minuto cada, são ~1 700 turnos/s — **~100 000 turnos/min contra os ~5–20 do GLM-5.3 e os ~100 do
GLM-4.7**, e ~10–17 mil chamadas/s ao Postgres contra o joelho de 200–300 pedidos/s da Micro (§1).
O código já não falha por si — sob excesso, os fornecedores recusam depressa, a cadeia passa ao
seguinte e, quando todos recusam, o membro recebe um erro claro com dinheiro e bloqueio devolvidos
e a página volta a tentar. **Mas responder a todos exige capacidade contratada, não código.**

**Fazer quando:**
- **Qualquer 429 do modelo principal** (`chat_upstream_retry` com `status: 429` em
  `primary:journey`, ou `ai_tool_stream_failed`/`ai_tool_round_failed` com 429): carregar créditos
  pré-pagos do AI Gateway e pôr o Workers AI em Unified Billing (20 → 50/min), e pedir um limite
  maior para o GLM-5.3-Flash no *Custom Requirements Form* do Workers AI.
- **> 100 turnos/min sustentados** (`ai_turn_served` nos Workers Logs): contratar débito com tecto
  publicado (escalão pago do fornecedor do terceiro e/ou do segundo nível, ou um modelo Workers AI de 300/min como principal
  dos turnos sem ferramentas) e repartir a cadeia por capacidade — não só em fallback.
- **`ai_begin_turn` + `ai_settle_turn` > 50 chamadas/s ou p95 > 50 ms:** a instância (§1); o dinheiro
  fica no Postgres (decisão tomada), o que cresce é a base.
- **`ai_tool_timeout` > 1 % das chamadas de ferramentas:** ver qual ferramenta (o campo `tool`) e
  dar-lhe cache ou um caminho mais curto.

**Adiado das auditorias de 2026-10-24 (corrigir quando se tocar nestes caminhos):**
- `/api/chat` e `/api/generate` ainda chamam o fornecedor antes de responder (sem stream imediata)
  e debitam antes da chamada com reembolso só dentro do handler.
- Um preâmbulo seguido de uma chamada de ferramenta no mesmo stream perde a ferramenta
  (`toolStream.ts`: o primeiro texto visível decide que é a resposta).
- `ai_begin_turn` não é idempotente por turno: um RPC que confirma depois dos 10 s do Worker deixa
  uma reserva que nenhum objecto conhece (expira cobrada, como antes).
- As leituras da pesquisa da plataforma continuam depois do orçamento de 2,5 s; o prompt do painel
  tem ~36 mil caracteres (reserva de ~52 mil tokens de entrada) — encurtar baixa a latência e as
  reservas; o limitador que falha responde 429 "limite" em vez de 503.

**Como medir:** Workers Logs (`$metadata.service = immigration`): `ai_turn_served` (`stage`),
`chat_upstream_retry` (`stage`, `status`), `ai_turn_upstream_unavailable`, `ai_turn_start_timeout`,
`ai_turn_unanswered`, `ai_tool_stream_outage`, `ai_tool_timeout`; no Postgres,
`select status, count(*) from ai_turn_reservations where created_at > now() - interval '1 day' group by 1`
(as `expired` são reservas que ninguém liquidou nem devolveu — devem ser zero).

## 15. Modo PANFILO.ai: e-mail, títulos nas listas do Hub, candidatos em SQL

**Hoje (2026-10-30, migrações `20261030100000/101000`):** cada notificação nova do Modo PANFILO.ai
(`panfilo_request`, `panfilo_quote`, lembretes, recusas, fechos) é só na app, `email_status 'skip'`
(regra do dono, 2026-10-25: nada se envia por e-mail enquanto os membros não puderem desligar os
e-mails). A excepção é a aceitação: cria uma marcação normal e `bookings_notify` envia os e-mails de
sempre. Um especialista que não abre a app perde as 48 h e o pedido expira. As listas Clientes e
Finanças do Hub (`hub_clients`, `hub_finance_summary`) lêem `service_title` dos serviços: uma marcação
nascida de uma proposta aparece sem título aí (só `hub_overview` e `booking_items` lêem o título do
pedido). A escolha dos candidatos (`find_case_specialists`) ordena as listas em cache do Worker (até
200 páginas) e só depois faz a leitura viva e limitada (`panfilo_case_candidates`, ≤ 20 ids).

**Porque espera:** 2 páginas verificadas e 30 membros; a taxa de resposta ainda não existe para medir;
as listas do Hub são do especialista e o título é cosmético; 200 páginas em cache cobrem a plataforma.

**Fazer quando:**
- **`sent → expired` > 30 % dos destinatários numa semana** (consulta abaixo) ou o dono o pedir:
  e-mail para `panfilo_request` (no máximo um por especialista por 6 h) e `panfilo_quote`, depois de
  existir a forma de os membros desligarem e-mails (`SettingsPage.tsx:269-273` é um interruptor
  estático); `render_notification_email` recebe os dois tipos atrás de um guarda md5, com factos
  estruturados e nunca o título, o texto ou a nota.
- **Um especialista perguntar pelo título de uma marcação em Clientes ou Finanças:** `hub_clients` e
  `hub_finance_summary` passam a `coalesce(s.title, pr.title)` pelos três `left join` de `hub_overview`,
  atrás do mesmo guarda md5.
- **> 150 páginas de especialistas listadas:** a selecção de candidatos passa para SQL (uma função
  `panfilo_case_search(kind, country, case_type, limit)` que aplica `panfilo_specialist_eligible` à
  tabela inteira), e `find_case_specialists` deixa de ler as listas em cache.

**Como medir:** `select count(*) filter (where status = 'expired' and answered_at is null)::numeric /
nullif(count(*), 0) from panfilo_request_recipients where created_at > now() - interval '7 days'`;
`select count(*) from business_profiles where status = 'active'` (as listadas) e `select count(*) from
business_profiles where is_verified and status = 'active'` (as que recebem); nos Workers Logs,
`ai_tool_outcome` com `tool: "find_case_specialists"` e o campo `exact_count`.

## Não esperar pela carga (pendentes de segurança/correcção)

- **Avaliações de especialistas (`reviews`):** a inserção continua directa na tabela
  (`SpecialistReviews.tsx`), sem limite de taxa, sem índice único `(business_id, user_id)` e sem
  recusar o próprio dono da página — e a média alimenta agora o envelope anónimo
  (`public_specialist_profile`), a vista partilhada do perfil e o termo `w_rating` de
  `rec_surface_specialists`. Dívida anterior à fusão (o plano de 2026-10-22 deixou-a de fora).
  Fazer: índice único + política restritiva que recuse `business_id` de uma página do próprio, e um
  RPC `review_submit` com `rec_rate_limit('review_submit', 5, 86400)` e `business_is_listed`.
  **Medir:** `select business_id, user_id, count(*) from reviews group by 1, 2 having count(*) > 1`
  e `select count(*) from reviews r join business_profiles b on b.id = r.business_id where b.owner_id = r.user_id`
  — hoje 1 par duplicado (as duas avaliações da página sem dono, apagadas pela migração A) e 0 auto-avaliações.
- **`rec_rate_limit` só conta chamadas concluídas:** o `INSERT` do limitador vai na transacção do
  RPC, e um `raise` de validação (`profile_incomplete`, `invalid_*`, `already_registered`, e o mesmo
  em `follow_user`/`block_user`) reverte-o — tentativas inválidas não gastam orçamento e chegam ao
  Postgres sem Worker à frente. Fazer, para todos os RPCs do padrão de uma vez: devolver as recusas
  de validação como carga (`{ok:false, hint}`) para o registo do limitador persistir, ou pôr uma
  rota do Worker com `allowRateLimit` à frente. **Medir:** `pg_stat_statements` das funções
  `specialist_register`/`specialist_update`/`follow_user` com `calls` muito acima de
  `recommendation_rate_limits.hits` no mesmo período.
- **Realtime:** não está a replicar e oscila; retirá-lo a favor do hub de chat depois de o hub ser
  verificado ponta a ponta (`CHAT_HUB` está em `dual`).
- **Pools partilhados:** retirar o `EXECUTE` a `authenticated` em `feed_pool_posts`,
  `feed_pool_stories`, `feed_pool_shorts_viral` e `feed_ranker_settings` quando o agregador os
  ler só no servidor (hoje lê-os com o token do visitante). O pool de stories aceita
  `expires_at` nulo, o RLS não.
- **`moderation_note`:** ~~a nota da equipa num post aprovado chega ao browser de todos os membros
  (`get_cached_feed_page` e a leitura directa).~~ **Resolvido por `20261015190000_post_moderation_record.sql`**
  (ainda por aplicar): a decisão passa para `post_moderation`, que só o autor do post e os
  administradores lêem; as três colunas de `posts` ficam sempre vazias e as projecções
  partilhadas deixam de as levar. **Ordem de entrega (cada passo com o "vai" do dono; os commits
  do ramo estão nesta ordem):** 1) o Worker, que retira os três campos de cada post que serve ou
  guarda em cache — seguro com o SQL de hoje, por isso vai primeiro; 2) a migração (ensaio antes:
  `supabase/tests/post_moderation_privacy.mjs --inject`); 3) o Pages (`src/`), que **só entra no
  `main` depois de a migração estar aplicada** — antes dela, os ecrãs que embebem
  `post_moderation` respondem PGRST200. **Pendente:** a migração que apaga as três colunas, só
  depois de 24 h de registos da API sem nenhum pedido que as nomeie.
