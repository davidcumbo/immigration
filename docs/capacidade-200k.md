# Capacidade para 200 000 em simultâneo — estado e provas

Escrito a 2026-11-07. Cada afirmação diz de onde vem: **[código]** lido neste repositório,
**[doc]** de `docs/load-testing.md` / `docs/lembretes-de-carga.md` (medições anteriores, com data),
**[a confirmar]** não verificado — não usar para decidir sem confirmar.

Regra do dono: **nenhuma carga contra produção** (immitrip.com, a base de dados, o Worker) sem
autorização escrita com dia, hora e volume. Nada aqui foi corrido contra produção.

## 1. Barreira anti-produção (feito)

`scripts/load/safeTarget.mjs` é a porta de todos os alvos de carga, antes de abrir qualquer ligação:

- **Proíbe** `immitrip.com` e subdomínios, `himmih.supabase.co`, o projeto `aqntoiismiwfjnknjhyk`,
  `immi7.pages.dev` e `immigration*.workers.dev`. Não há flag nem variável de ambiente que o contorne;
  uma autorização escrita para produção implica uma alteração revista **deste ficheiro**.
- **Só aceita** loopback, redes privadas e `.localhost`. Qualquer outro host (staging) tem de estar
  nomeado exatamente em `LOAD_STAGING_HOSTS` — sem wildcards — e, mesmo assim, nunca um host de produção.
- Aplicada em `gen.mjs` (`--base`, `--fake`) e em `load-worker-read-routes.mjs` (`LOAD_BASE_URL`, antes
  recebia qualquer endereço com um token real; passou também a `redirect: 'error'`).
- `scripts/load/safeTarget.test.mjs` (7 testes) inclui um teste que falha se uma ferramenta deixar de a chamar.
  Os scripts k6 e o `seed-profiles.mjs` (que já tem a sua guarda) têm de seguir a mesma regra.

## 2. O que cada utilizador faz por minuto (parcial)

| Parte | Por utilizador visível | Com 200 000 em simultâneo | Origem |
|---|---|---|---|
| Session pulse (badges, conformidade) | 1 pedido/min (+ ao voltar ao separador, mín. 20 s entre pedidos) | ~3 300 pedidos/s ao Worker | [código] `src/lib/sessionPulseStore.ts` |
| Páginas do feed | ver `docs/load-testing.md` (3 páginas por sessão) | ver modelo | [doc] |
| Realtime | só dentro de um chat | desconhecido: o hub nunca foi testado com carga | [código] [doc] |

Por medir ainda: vídeo (Mbps por espectador), notificações e push, e-mail, Business e Ads.

## 3. Achados

**F1 — A verificação de bloqueios é por pedido e não pode ir para o KV.** `worker/index.ts`
(`blockedAmong`, `handleProfileView`) chama `rec_blocked_among` / `users_are_blocked` em cada pedido,
depois da cache partilhada, de propósito: o bloqueio é por visitante e falha para o lado seguro (503).
O KV lê com `cacheTtl: 30` (`worker/cache/cache.ts`) e é eventualmente consistente entre pontos de
presença: apagar a chave ao bloquear **não** a apaga em todo o lado de imediato. Uma cache de bloqueios
no KV deixaria ver conteúdo de quem se bloqueou durante dezenas de segundos. **Decisão (dono, sem
preferência): manter a verificação por pedido.** Fica o custo de base de dados, que se resolve com
compute e réplicas de leitura; a alternativa sem custo de segurança é um Durable Object por visitante
(consistência forte), por desenhar e medir em staging.

**F2 — O session pulse não toca na base de dados quando está em cache, mas tem custo de KV.**
`worker/cache/sessionPulse.ts`: uma entrada por conta, TTL de segurança de 10 min, apagada por eventos
da base de dados. A 200 000 em simultâneo: ~3 300 leituras/s e, em regime, ~330 escritas/s de KV
(200 000 ÷ 600 s). Tarifas do KV **[a confirmar]** na página de preços atual da Cloudflare antes de
orçamentar.

**F3 — Realtime fora dos chats está barrado por teste.** `src/lib/realtimeChatOnly.test.ts` falha o build
se um `postgres_changes` aparecer fora de chats. Canais de cliente encontrados: suporte (`Dashboard`,
`DeactivatedPage`), `AdminPage`, caixa de mensagens e grupo (`MessagesPage`, `ChatGroupPage`) — todos
dependentes de o utilizador abrir um chat. O risco que sobra é o hub de chat (Durable Objects), por
testar: é o item de maior incerteza e exige staging.

**F4 — Os pedidos diretos do browser ao PostgREST contornam as caches do Worker.**
`scripts/direct-db-audit.mjs`: 642 chamadas diretas (400 leituras de tabela, 242 funções) em 132
ficheiros, com teto fixo em 642. Mais chamadas: `profiles` ×24, `saved_items` ×22, `posts` ×18.
Cada nova leitura direta passa ao largo de qualquer cache de borda. A auditoria por item (N+1) e de
índices fica por fazer: os documentos dizem que as tabelas atuais são pequenas e que índices a mais
custam em cada escrita, por isso a medição tem de ser feita no staging com volume, não à vista.

**F5 — As ferramentas de carga podiam apontar à produção.** Corrigido em §1.

## 4. Por fazer (ordem proposta)

1. Cenários novos no gerador: chat por WebSocket (contra `wrangler dev` do hub) e bytes de vídeo.
2. Scripts k6 para o staging, com a mesma barreira e metas de latência e erros.
3. Staging real (projeto Supabase descartável + Workers próprios) e teste em degraus, com os dados do
   §2 da pergunta anterior: dimensionar o compute pelos pedidos/s por vCPU medidos, não estimados.
4. Auditoria de N+1 e índices contra o staging com volume.
