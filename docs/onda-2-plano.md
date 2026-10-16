# Onda 2 — tirar do Postgres os pedidos directos do browser

Plano de 2026-10-16, feito a partir do tráfego real de 2026-10-11..15 (logs do Supabase + Analytics
Engine) e do código em produção (d9517381). Seis rastreios, um planeador e um crítico independente;
este documento já traz as correcções do crítico. Cada pacote precisa do "go" do dono para o seu deploy.

## Onde estamos (medido)

- 3–4 membros por dia, 268 minutos de uso em 5 dias, **10,86 pedidos directos ao Postgres por minuto
  de uso**. O pulso da sessão passou para a borda em 2026-10-15 (−78 % das suas chamadas, medido num
  dia completo): ponto de partida desta onda **9,96**.
- **Um arranque da app é o momento caro:** 88 arranques em 268 minutos (um a cada 3 min, 77 de iOS),
  mediana de 13 pedidos directos nos 20 s seguintes; 44 % de todos os pedidos directos caem nessas
  janelas. Cada arranque esvazia a memória da app, por isso subir tempos de cache só ajuda dentro da
  mesma vida da página — as alavancas reais são juntar ao pedido de arranque, carregar só quando se
  abre, e apagar leituras mortas.
- 13 dos 88 arranques vieram menos de 60 s depois do anterior (6 em menos de 10 s): causa por
  investigar (recarregamento por versão nova? dois dispositivos?). Valem até ~0,6 pedidos/min.
- O caminho de recurso da Home acontece por **token velho**: /api/home/page respondeu 401 em 9
  casos, /api/feed/page 11 de 13, /api/home/sidebar 3 de 8, /api/mentoring/upcoming 2 de 2 — o
  token vem do estado do React, expirado depois de o iOS retomar a app.

## Ordem dos pacotes (corrigida pelo crítico)

| # | pacote | Δ pedidos/min | tipo | estado |
|---|---|---|---|---|
| 0 | **S1 — verificações de bloqueio do Worker fecham em falha** | 0 (privacidade) | Worker | **feito no ramo `sec/worker-block-fail-closed` (9944f6a3)**, falta o go |
| 1 | **P — nada pessoal no IndexedDB** (`isPersistablePublicQueryKey` só vê a raiz da chave: `community.myInPerson` com inscrições e valores de contribuição, `community.myGroups` e `['feed','shorts-grid']` são gravados no dispositivo) | 0 (privacidade) | Pages | obrigatório na 1.ª release |
| 2 | A — rails de sugestões: leituras mortas e duplicadas | −1,06 | Pages | |
| 3 | B — token fresco nas chamadas ao Worker | −0,21 (move carga para o Worker) | Pages | |
| 4 | D — dieta da página de perfil | −1,10 | Pages | |
| 5 | C — leituras do arranque passam a "quando se abre" | −0,45 | Pages | |
| 6 | F — cadência das recomendações | −0,44 | Pages | |
| 7 | E — capa do perfil, países, anúncios de capa | −0,31 | Pages | |
| 8 | H — Shorts, stories, comentários (líquido) | −0,26 | Pages | depois de P e de `failClosed` |
| 9 | G — mensagens e o meu negócio | −0,22 | Pages | |
| 10 | I — stories da Home esperam pelo agregador (`scale/w1-strips`) | −0,30 | Pages | em correcção (2 bloqueadores de privacidade) |
| 11 | J — verificação da cabeça da Home sem duplicados + composição que fecha em falha | −0,16 | Pages | |
| 12 | M1 — `session_bootstrap` v2 (config, perfis de namoro/viagem, CV, negócios, contadores) | ~−0,9 | migração + Pages | precisa de religar as queries ao valor do arranque |
| 13 | M2 — vista de perfil v2 (contadores, CV público) | −0,06 | migração | depois de S1 |
| 14 | E1 — arranque servido pela borda | −0,21 | migração + Worker | 2 decisões do dono |

Regras de fusão: B antes de I e J (todos mexem em `useHomeFeed.ts`); I antes de J; A antes de F; D
antes de E e G (`ProfilePage.tsx`); o `failClosed` de `blocking.ts` tem de entrar com H ou antes.

### Condições de segurança que o crítico acrescentou

- **S1 primeiro.** Cinco rotas do Worker serviam conteúdo sem filtro quando a verificação de
  bloqueio falhava (página do feed, comentários de stories, hub de Paths, vista de perfil, tokens de
  vídeo das stories). Até S1 estar em produção, o "perfil bloqueado" do pacote D não fecha em falha.
- **A** tem de fazer o bloqueio/silenciar invalidar `accompany.all` (não esperar por H).
- **F:** o `gcTime` dos rails não pode passar de 10 min (com 30 min, uma lista antiga é desenhada
  enquanto se actualiza — até 30 min depois de alguém te bloquear). Não passar de 10 min sem o dono.
- **H:** primeiro tirar a grelha de Shorts (e tudo o que tem a marca de chave por pessoa) da
  persistência, com teste em `sessionIsolation`; só depois subir o `staleTime`. A cache nova de
  comentários também é invalidada por bloquear/silenciar.
- **E1:** a decisão sobre dados em repouso no KV tem de listar TODAS as chaves do arranque v2
  (participação no namoro, destino da viagem, negócios), não só email/data de nascimento/género.
- O ecrã /turismo (`TurismoStories.tsx`) também usa `fetchBlockedAmong` em modo que falha aberto: corrigir
  com `failClosed` no mesmo pacote que H.

## O que estes números valem (honesto)

- Contando só os pedidos directos: 9,96 → ~4,1 por minuto de uso depois dos 14 pacotes.
- **Mas o joelho medido (200–300 pedidos/s) é da base inteira.** O Worker também lhe pede ~1,7
  chamadas PostgREST e 0,89 confirmações de Auth por minuto de uso. Com isso, hoje a base aguenta
  ~1 200 utilizadores em simultâneo; depois da onda 2, ~2 240 (×1,9). **A onda 2 é necessária mas não
  chega para 1M.**
- B não é poupança líquida: cada página que deixa o caminho directo passa a custar um
  `feed_page_overlay` (e talvez o vector e uma confirmação de Auth) do lado do Worker.

## Depois da onda 2 — o que falta para o objectivo

1. **Verificação local dos tokens nas rotas do Worker** (`AUTH_REMOTE_CHECK` local + lista de bloqueados
   na borda): ~0,9 confirmações de Auth por minuto de uso, o gatilho de §4 dos lembretes dispara a
   ~3 400 utilizadores. Decisão do dono, rota a rota.
2. **Os bloqueios de cada pessoa em KV**, invalidados por gatilhos como o pulso, a falhar fechado:
   tira a maior parte dos `rec_blocked_among` / `users_are_blocked` do Worker.
3. **Rails de recomendação na borda** (lembretes §2) e **eventos de recomendação pela fila**
   (`himmih-engagement`, lembretes §5).
4. **Uma instância maior ou réplicas de leitura** (lembretes §1): para 100 mil em simultâneo no joelho
   seriam precisos ~0,15 pedidos directos por minuto de uso — 27× abaixo do fim da onda 2.

## Medir depois de cada release

Pedidos directos por minuto de uso (minutos = pulsos na borda + pulsos directos), pedidos por
arranque, repetições na mesma vida da página, 401 por rota do Worker, p95/p99 de /api/home/page
(hoje p50 1,22 s, p95 2,11 s, p99 2,67 s), lotes de `path_signal_events` por dia. As consultas estão
em `docs/runbooks/session-pulse.md` ("Verify") e na memória `reference_supabase_edge_logs_traffic`.

## Encontrado pelo caminho (não é carga)

- Desde 20261015140000 os membros não têm DELETE em notificações: os botões apagar/limpar da página
  de notificações não fazem nada (decisão consciente — ver o cabeçalho da migração — mas a UI tem de
  deixar de os mostrar ou passar a esconder em vez de apagar).
- `App.tsx` testa `profile.is_active`, que não é coluna: o ecrã de conta desactivada nunca aparece.
- `/api/events/shorts` respondeu 429 a 51 de 323 pedidos (lembretes §9 pedia para ver este limite).
- A latência de /api/home/page (p50 1,22 s) condiciona os pacotes I e J — merece uma análise própria
  (confirmação de Auth, Hyperdrive, passos em série).
