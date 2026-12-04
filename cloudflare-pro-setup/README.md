# cloudflare-pro-setup

Configuração de segurança e performance do plano **Cloudflare Pro** para a zona `immitrip.com`, como
código: **planeia por defeito, aplica só a pedido, desfaz-se num comando.**

```sh
cd cloudflare-pro-setup
npm install
npm run setup        # PLANO: lê a zona live e mostra cada diferença. Não escreve nada.
npm run apply        # APLICA: guarda o estado anterior, escreve, e volta a ler para confirmar.
npm run rollback     # plano do rollback; `npm run rollback -- --apply` executa-o.
```

Cada passo também corre sozinho (`npm run waf`, `custom`, `ratelimit`, `polish`, `cache`, `security`,
`bots`), em plano por defeito; acrescente `-- --apply` para aplicar só esse passo.

## Variáveis de ambiente

Copie `.env.example` para `.env` nesta pasta (o `.env` está no `.gitignore` e nunca vai para o GitHub).

| Variável | Valor |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Token com as permissões abaixo. **O valor do `.env` desta pasta ganha ao do ambiente**: o `CLOUDFLARE_API_TOKEN` global desta máquina é o do wrangler e só edita *Zone Settings*. |
| `ZONE_NAME` | `immitrip.com` |
| `CLOUDFLARE_ACCOUNT_ID` | `17c5b1e08e1e88ce1d6490ab28ddc4a3`. O run recusa uma zona de outra conta. |

**Token** (*My Profile → API Tokens → Create Custom Token*), limitado a **Specific zone → immitrip.com**,
com data de expiração. Apague-o quando terminar.

- Zone → Zone → Read
- Zone → Zone Settings → Edit
- Zone → Zone WAF → Edit (custom rules, managed rules, rate limiting, leaked credentials)
- Zone → Bot Management → Edit (Super Bot Fight Mode)

## O que configura

| # | Recurso | Valor | Via | Documentação |
|---|---|---|---|---|
| 1 | Cloudflare Managed Ruleset | ativo | API | [Managed Rules](https://developers.cloudflare.com/waf/managed-rules/) |
| 1 | OWASP Core Ruleset | PL1, score ≥ 40, block | API | [OWASP](https://developers.cloudflare.com/waf/managed-rules/reference/owasp-core-ruleset/) |
| 1 | Exceções nas managed rules | webhook Stripe e webhook do feed saltam-nas | API | [WAF exceptions](https://developers.cloudflare.com/waf/managed-rules/waf-exceptions/) |
| 1 | Leaked credentials detection | ligado | API | [Leaked credentials](https://developers.cloudflare.com/waf/detections/leaked-credentials/) |
| 2 | Custom rule 1: webhook Stripe | salta SBFM, managed rules, rate limiting, BIC, security level | API | [Skip options](https://developers.cloudflare.com/waf/custom-rules/skip/options/) |
| 2 | Custom rule 1b: webhook do feed (`POST /api/internal/db-event`, pg_net → Worker, HMAC verificado no Worker) | salta SBFM, managed rules, rate limiting, BIC, security level — sem isto o SBFM desafia o pg_net, que não resolve desafios | API | [Skip options](https://developers.cloudflare.com/waf/custom-rules/skip/options/) |
| 2 | Custom rule 1c: hostname do túnel edge-db (`db-edge.immitrip.com`, Hyperdrive → Access service token → Cloudflare Tunnel → Postgres; `docs/runbooks/edge-db.md`) | salta SBFM, managed rules, rate limiting, BIC, security level só nesse hostname — o portão é o Access (service token), avaliado depois destas fases; sem isto o SBFM desafia o Hyperdrive, que não resolve desafios (medido 2026-10-08: `cf-mitigated: challenge` em todos os pedidos) | API | [Skip options](https://developers.cloudflare.com/waf/custom-rules/skip/options/) |
| 2 | Custom rule 1f: uploads de media (`POST /api/upload`, `/api/stories/upload/*`, `/api/shorts/upload/*`, posters) | salta as managed rules (OWASP) — falsos positivos em POSTs binários bloqueavam stories em foto antes do Worker | API | [Skip options](https://developers.cloudflare.com/waf/custom-rules/skip/options/) |
| 2 | Custom rule 2: link previews | salta só o SBFM (GET/HEAD, fora de `/api/`) | API | [Custom rules](https://developers.cloudflare.com/waf/custom-rules/) |
| 2 | Custom rule 3: países | bloqueia CN, RU, KP; crawlers verificados isentos | API | [Fields](https://developers.cloudflare.com/ruleset-engine/rules-language/fields/) |
| 2 | Custom rule 4: área admin | managed challenge em `/admin` e `/admin/*` | API | [Custom rules](https://developers.cloudflare.com/waf/custom-rules/) |
| 3 | Rate limiting SSO Ads/Business | 20 pedidos/60 s por IP → block 600 s | API | [Rate limiting](https://developers.cloudflare.com/waf/rate-limiting-rules/) |
| 4 | Polish | lossy + WebP (efeito não observado nas imagens do Pages) | API | [Polish](https://developers.cloudflare.com/images/polish/) |
| 4 | Early Hints | on | API | [Early Hints](https://developers.cloudflare.com/cache/advanced-configuration/early-hints/) |
| 4 | Speed Brain | on (prefetch só a partir da cache) | API | [Speed Brain](https://developers.cloudflare.com/speed/optimization/content/speed-brain/) |
| 4 | Rocket Loader | **off, fixado**: reescreve os scripts e o CSP bloqueia-os | API | [Rocket Loader](https://developers.cloudflare.com/speed/optimization/content/rocket-loader/) |
| 5 | Always Use HTTPS | on (já estava) | API | [Always Use HTTPS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/always-use-https/) |
| 5 | HTTP/3 | on | API | [HTTP/3](https://developers.cloudflare.com/speed/optimization/protocol/http3/) |
| 5 | Browser Cache TTL | 0 = respeita a origem (já estava) | API | [Browser Cache TTL](https://developers.cloudflare.com/cache/how-to/edge-browser-cache-ttl/) |
| 6 | Security Level | medium (já estava) | API | [Security Level](https://developers.cloudflare.com/waf/tools/security-level/) |
| 6 | Browser Integrity Check | on (já estava) | API | [BIC](https://developers.cloudflare.com/waf/tools/browser-integrity-check/) |
| 6 | TLS 1.3 | `zrt` = TLS 1.3 + 0-RTT (ligado pelo dono; a Cloudflare só usa 0-RTT em GET/HEAD/OPTIONS) | API | [TLS 1.3](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/tls-13/) · [0-RTT](https://developers.cloudflare.com/speed/optimization/protocol/0-rtt-connection-resumption/) |
| 7 | Super Bot Fight Mode | definitely automated: managed challenge; verified bots: allow; static resources: on; JS detections: off; bots de IA: não bloqueados (escolha do dono, 2026-10-06) | API (dashboard em alternativa) | [SBFM](https://developers.cloudflare.com/bots/get-started/super-bot-fight-mode/) · [API](https://developers.cloudflare.com/api/resources/bot_management/methods/update/) |

As regras do projeto levam o prefixo **`[immi-pro]`**. Uma regra sem esse prefixo nunca é editada nem apagada.
Isto inclui as cinco regras `[immi-bot]` de `scripts/cloudflare-bot-defense.mjs` (`npm run cf:bots` na raiz),
que ficam como estão, **depois** das nossas.

## A ordem é parte da segurança

As custom rules correm antes do rate limiting, das managed rules e do Super Bot Fight Mode
([interoperabilidade](https://developers.cloudflare.com/waf/feature-interoperability/)). A regra `[immi-bot]` 1/5
faz *skip* do resto das custom rules para o webhook do Stripe. Se a exceção do SBFM ficasse depois dela,
nunca seria avaliada, e o SBFM desafiaria o Stripe, com perda de eventos de pagamento. Por isso:

- as regras `[immi-pro]` vão **sempre primeiro**. O `npm run cf:bots apply` foi atualizado para as manter à frente;
- o passo 7 **recusa ligar o SBFM** enquanto a regra 1 (webhook) não estiver ativa em primeiro lugar;
- um `npm run apply` completo corre o passo 2 antes do 7, e por isso a interlock passa.

## Diferenças em relação ao pedido original, e porquê

Cada ponto foi verificado em 2026-10-06 contra a zona live (chamadas só de leitura), a documentação da
Cloudflare ou o código do repositório.

| Pedido | Feito | Porquê |
|---|---|---|
| OWASP id `4814384a…a3e8f2cd6` | ids resolvidos **pelo nome** em cada run (`…c25d2f1f`) | O id do pedido não existe na zona. |
| Exposed Credentials Check | desligado (ativável em `config.ts`); **leaked credentials detection** no lugar dele | A Cloudflare deprecou o ECC. Além disso, as passwords vão para `himmih.supabase.co` e nunca passam por esta zona. |
| Skip SBFM com `"ruleset": "super_bot_fight_mode"` | `"phases": ["http_request_sbfm"]` | É assim que a API salta o SBFM; o outro formato é inválido. |
| Webhooks `/webhooks/stripe`, `/webhooks/paypal` | `/api/credits/webhook` | É o único webhook (Stripe; os depósitos Ads usam o mesmo). Não há PayPal. |
| Bloquear tráfego sem User-Agent | não duplicado | O `[immi-bot]` 5/5 já faz isso, com as rotas de SEO deliberadamente abertas. Se essa regra desaparecer, o passo 2 cria a sua própria. |
| `/admin` com `contains` | `eq "/admin"` ou `starts_with "/admin/"` | `contains` apanharia `/api/admin/*` (um pedido XHR não resolve o desafio e o painel admin partia) e perfis como `/profile/admin-joe`. |
| Rate limit em `/api/auth/login`, 5/min, com `http.request.method` | rotas SSO Ads/Business, 20/min, sem método | O login não passa por esta zona. O plano Pro não aceita o método numa expressão de rate limiting. Com 5/min, utilizadores atrás do mesmo IP móvel (CGNAT) ficavam bloqueados. |
| Rate limit dentro de uma custom rule | regra na phase `http_ratelimit` | O rate limiting tem phase própria. O Pro tem 2 slots: um é o `[immi-bot]`, o outro é este. |
| WebP por configuration rule com expressão `true` | definição de zona `webp: on` | Tem o mesmo efeito, sem ruleset extra nem permissão extra. |
| `cache_ttl_min: 1` | não enviado | A definição não existe: a API responde 1003 "Undefined zone setting". |
| `browser_cache_ttl: 1800` | mantido em **0** | 1800 substituiria o `max-age=0, must-revalidate` de `index.html`, `sw.js`, `boot-recovery.js` e `/icons/*`. Os telemóveis ficariam até 30 minutos com o deploy anterior (o incidente "Something went wrong" de 2026-10-05). |
| Auto Minify | não enviado | A Cloudflare retirou o Auto Minify. O Vite já minifica todo o JS/CSS. |
| `browser_integrity_check` | `browser_check` | É o nome real da definição na API. |
| SBFM só por dashboard | API, com o dashboard como alternativa | `PUT /zones/:id/bot_management` (permissão *Bot Management Write*). |
| SBFM: JavaScript detections ON | **OFF** | Injeta um script inline. O CSP do site (`public/_headers`) não permite inline nem tem nonce, por isso o browser recusaria o script em todas as páginas. Primeiro é preciso um CSP com nonce, nunca `unsafe-inline`. |
| SBFM: Block AI Bots ON | **disabled** | O dono permitiu os crawlers de IA da lista de desenvolvimento enquanto a plataforma é construída (2026-09-05). Para levantar a exceção, mudar os três sítios ao mesmo tempo: `DEV_ALLOWED` no script de bots, `worker/botDefense.ts` e `public/robots.txt`. Depois, `ai_bots_protection: 'block'`. Há um teste que falha se as camadas discordarem. |
| SBFM: Likely automated | não existe no Pro | Só existe no Business e acima. |
| Botão "Speed optimizations" do dashboard | definições ligadas uma a uma | O pacote não diz o que liga. O código fixa o Rocket Loader em off e regista cada definição. |

**O que a API do SBFM ensinou (2026-10-06):**
- A API recusa `enable_js: false` enquanto o Bot Fight Mode antigo estiver ligado em `stale_zone_configuration`
  (resto do plano Free). O passo 7 envia `fight_mode: false` no mesmo pedido.
- O `ai_bots_protection` antigo e as políticas de IA de 2026 (`ai_training`, `ai_search`, `ai_user`) mudam
  em conjunto, por isso o projeto gere os quatro campos.
- O passo 7 envia só os campos que mudam e confirma que os outros ficaram iguais. Reenviar o objeto inteiro dava 400.
- Mesmo com as JS detections off, as páginas continuam a receber um script inline `window.__CF$cv$params`, que o
  CSP bloqueia (só gera um erro na consola). A causa provável é o *Precursor* (Quick Actions no dashboard), mas a API
  não o mostra. Este script já existia antes deste projeto.

## Super Bot Fight Mode pelo dashboard (alternativa manual)

Use isto só se não der para usar a API (token sem *Bot Management → Edit*). **Antes, a custom rule 1
(webhook Stripe) tem de estar ativa**: corra `npm run custom -- --apply` e confirme com `npm run custom`.

1. Dashboard → `immitrip.com` → **Security → Settings**, filtrar por **Bot traffic**.
2. **Bot Fight Mode**: desligado. Não pode ter exceções e desafiaria o Stripe.
3. **Super Bot Fight Mode**: ligado, com:
   - **Definitely automated**: *Managed Challenge*. Passa a *Block* depois de uma semana sem falsos positivos nos Security Events.
   - **Likely automated**: não existe no Pro.
   - **Verified bots**: *Allow*.
   - **Static resource protection**: *On*.
   - **JavaScript detections**: *Off* (ver acima, CSP).
   - **Block AI Bots**: *Off* enquanto durar a exceção do dono (ver acima).

## Depois de aplicar: verificar

- **Stripe**: Dashboard Stripe → *Developers → Webhooks →* endpoint `immitrip.com/api/credits/webhook` →
  *Send test webhook*. A resposta tem de vir do Worker, nunca 403 da Cloudflare. Volte a enviar (*Resend*)
  as entregas que tenham falhado.
- **Webhook pela edge**: um `POST` não assinado a `/api/credits/webhook` tem de receber o erro JSON do Worker,
  e não `cf-mitigated: challenge`.
- **Link previews**: partilhar um link do immitrip.com nas apps de conversa mostra título e imagem.
- **Ads/Business**: abrir o Ads e o Business a partir do HIMMIH (o SSO tem de funcionar).
- **Admin**: abrir `/admin` diretamente. Pode aparecer um desafio rápido; o painel tem de funcionar depois.
- **Google**: Search Console → *URL Inspection* numa página pública.
- **Security → Events**: filtrar por *Service* (Managed rules, Super Bot Fight Mode, Custom rules) durante os
  primeiros dias, à procura de falsos positivos (sobretudo do OWASP em textos longos e no chat da IA).

O tráfego automatizado legítimo da própria equipa (por exemplo `verify-live.mjs` e os load tests) passa a ser
desafiado pelo SBFM. Verifique deploys pelo URL `https://<id>.immi7.pages.dev`, que não está nesta zona.

## Rollback

`npm run rollback` mostra o que faria. `npm run rollback -- --apply` faz o seguinte:

1. remove todas as regras `[immi-pro]` (as outras ficam, pela mesma ordem);
2. repõe cada definição, a configuração de bots e a leaked credentials detection com o valor que tinham
   **antes da primeira alteração deste projeto**, mas só se o valor live ainda for o que o projeto escreveu.
   Um valor que alguém mudou entretanto é reportado e fica como está.

Cada `--apply` guarda o estado anterior em `backups/<timestamp>.json` (no `.gitignore`) **antes** de
escrever. O ficheiro é atualizado a cada alteração, por isso um run interrompido também deixa backup.

## Garantias do código

- **Plano por defeito.** O cliente HTTP de um run em plano recusa qualquer pedido que não seja GET.
- **Atómico por phase.** Cada ruleset é escrito numa só operação versionada: se a Cloudflare rejeitar uma
  regra, nada muda.
- **Lido de volta.** Depois de cada escrita, o estado live é relido e comparado com o que foi enviado.
- **Limites do Pro verificados antes de escrever**: 20 custom rules, 2 de rate limiting, 4096 caracteres
  por expressão, e só os campos de expressão que o Pro aceita em rate limiting.
- **O token nunca é impresso.** Só vai no header `Authorization`, e os erros mostram a resposta da
  Cloudflare, nunca o pedido.
- **Testes**: `npm test` (lógica de regras, ordem, merge, idempotência, coerência com `public/_headers` e
  com o script de bots) e `npm run typecheck`.

## Ficheiros

```
src/config.ts            zona, token, e todas as decisões de política (com o porquê)
src/api.ts               cliente REST (retries, timeouts, só-leitura em plano)
src/context.ts           descoberta da zona, backup, execução e resumo dos passos
src/rules.ts             as regras e o merge (sem I/O; coberto por rules.test.ts)
src/rulesets.ts          ler/escrever uma phase: diff, validar, backup, escrever, reler
src/settings.ts          definições de zona: comparar, escrever, verificar
src/01-waf-managed.ts … src/07-bots.ts   os passos
src/index.ts             orquestrador (passos 1→7; uma falha não pára os seguintes)
src/rollback.ts          desfazer
../scripts/link-preview-agents.mjs       lista partilhada com o script de bots
```
