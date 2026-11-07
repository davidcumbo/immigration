# Prompt de deploy — a app nativa (trabalho de 2026-11-05)

Cole este prompt numa sessão com acesso à produção. Nada do que está abaixo foi aplicado ou
publicado pela sessão que o escreveu (ramo `claude/optimistic-faraday-us4nfd`); a decisão de
publicar é do dono, passo a passo e pela ordem indicada. O guia completo é `docs/mobile-app.md`.

---

Publica o trabalho da app nativa HIMMIH (ramo `claude/optimistic-faraday-us4nfd`) **por esta ordem**,
parando em qualquer passo que falhe. Nunca apliques uma migração sem a ensaiar primeiro dentro de
`BEGIN … ROLLBACK`, e corre as suites de base de dados locais antes de cada uma (AGENTS.md).

1. **Portas no ramo**: `npm run lint`, `npm run lint:worker`, `npm run security:check`, `npm test`,
   `npm run build`, `npm run build:app`. Todas verdes antes de qualquer passo seguinte.

2. **Migrações (Supabase), por esta ordem e só depois do ensaio**:
   - `supabase/migrations/20261105130000_device_push_tokens.sql` — tabela `device_push_tokens` (RLS
     ligado, sem políticas), funções `push_register_device` / `push_forget_device` (como o membro) e
     `push_forget_token` (service role), e o trigger `push_announce_notification` em
     `notifications` (inerte até existirem os segredos do Vault `feed_webhook_url` /
     `feed_webhook_secret`, que já existem para os eventos do feed e do pulso).
   - `supabase/migrations/20261105140000_account_delete_self.sql` — tabela `account_deletions` e a
     função `account_delete_self()`. Ensaiar numa conta de teste dentro de `BEGIN … ROLLBACK` e
     confirmar: linhas em cascata apagadas, referências `set null` limpas, perfil anonimizado,
     `auth.identities` / `auth.sessions` / `auth.mfa_factors` sem linhas, `auth.users` com e-mail
     tombstone e `banned_until` no ano 9999. **Esta migração é condição para submeter a app às
     lojas** (a Apple recusa uma app em que apagar a conta não funcione).
   - `supabase/migrations/20261106100000_notification_preferences.sql` (trabalho de 2026-11-06) —
     tabela `notification_preferences` (RLS ligado, sem políticas), funções
     `notification_preferences_get` / `notification_preferences_set` (como o membro),
     `notification_category` / `notification_categories` / `notification_wanted`, e as novas
     versões de `push_announce_notification()` e `dispatch_pending_notification_emails()`, que
     perguntam às preferências antes de enviar. Depende da primeira (substitui o trigger dela).
     Verificar no ensaio: `select public.notification_category('journey_documents_reminder')` →
     `journey`; uma notificação com `email_status = 'pending'` de uma conta com e-mail desligado
     fica `skip` depois de `dispatch_pending_notification_emails()`. A suite
     `supabase/tests/notification_preferences.sql` corre em CI numa base descartável.
   - Continua por aplicar a migração do prompt anterior, `20261030090000_feed_help_description.sql`,
     se ainda não o foi.

3. **Worker (`wrangler.worker.jsonc`)**:
   - Segredo novo: `FCM_SERVICE_ACCOUNT` (o JSON da conta de serviço do Firebase, inteiro) —
     `wrangler secret put FCM_SERVICE_ACCOUNT --config wrangler.worker.jsonc`. Sem ele o Worker
     reconhece os eventos `push` e não envia nada (`skipped: no_account` no log).
   - Vars novas já no ficheiro: `APP_MIN_VERSION` (`1.0.0`), `APP_STORE_URL_IOS` e
     `APP_STORE_URL_ANDROID` (vazias até as páginas das lojas existirem).
   - `npm run cf:deploy`. O Worker passa a: responder ao preflight e marcar as respostas para as
     duas origens da app (`worker/appCors.ts`), servir `GET /api/public/app-version`,
     `POST /api/push/register|forget`, `POST /api/account/delete`,
     `GET`/`PUT /api/account/notifications` e `GET /api/account/standing`, aceitar `kind: "push"`
     no canal de eventos da base de dados, e dar `Cross-Origin-Resource-Policy: cross-origin` às
     bibliotecas públicas fixas (capas, canvas, geo, ícones…). O build do site passa a escrever
     `dist/third-party.json` (Definições › Sobre › Bibliotecas de código aberto).
   - O `public/_headers` (deploy Pages, se ainda em uso) ganhou as mesmas regras para as
     bibliotecas públicas e os tipos dos ficheiros `.well-known`.

4. **Verificar no site publicado** (nada muda para o browser):
   - `curl -sI https://immitrip.com/api/public/app-version` → 200, `cache-control: public, max-age=300`.
   - `curl -sI -H 'Origin: https://app.immitrip.com' https://immitrip.com/api/public/app-version | grep -i access-control` → `access-control-allow-origin: https://app.immitrip.com` e `vary: origin`; com `Origin: https://evil.example` → nenhum cabeçalho `access-control-*`.
   - `curl -sI https://immitrip.com/covers/` de uma capa existente → `cross-origin-resource-policy: cross-origin`.
   - A página `/privacy` mostra "Última atualização: 5 de novembro de 2026" e a frase sobre
     Definições › Conta › Eliminar conta; o botão existe em Definições › Conta no site.
   - Uma conta de teste: Definições › Conta › Eliminar conta → escrever a palavra → sessão termina;
     voltar a entrar com o mesmo e-mail falha; criar conta com esse e-mail volta a ser possível.
   - Definições (2026-11-06): uma só lista de linhas agrupadas; Definições › Notificações grava
     (com a terceira migração) e diz "ainda não disponível" sem ela; Segurança › Alterar
     palavra-passe funciona numa conta de e-mail; "Terminar sessão nos outros dispositivos"
     mantém a sessão atual; Acessibilidade › Reduzir movimento pára as animações nesta
     janela; Terminar sessão no fim da lista.
   - Definições por dentro (2026-11-06): Estado da conta mostra o cabeçalho e as verificações
     (`curl -sI https://immitrip.com/api/account/standing` sem sessão → 401); Ajuda e apoio ›
     Comunicar um problema chega à conversa com o suporte em Mensagens; Sobre › Bibliotecas de
     código aberto lista `https://immitrip.com/third-party.json` (200, JSON com `packages`);
     Permissões do dispositivo lê sem pedir nada.

5. **Só depois, do lado do dono (fora do git — `docs/mobile-app.md` §4)**: contas Apple Developer e
   Google Play, projeto Firebase (ficheiros `google-services.json` / `GoogleService-Info.plist`
   fora do git), ids OAuth do Google e a sua lista em Supabase › Auth › Providers (Google e Apple),
   hostname `app.immitrip.com` no widget Turnstile, `APPLE_TEAM_ID` e `ANDROID_CERT_SHA256` no
   ambiente da máquina que faz o deploy do site (escrevem `dist/.well-known/…`), keystore de
   upload e, no Xcode, o pacote FirebaseMessaging. Depois: `npm run cap:sync`, abrir no Xcode e no
   Android Studio, testar num iPhone e num Android reais (lista em `docs/mobile-app.md` §7) e só
   então submeter.

Não publiques a app nas lojas, não actives o push nem apagues contas reais a partir desta sessão:
cada um desses passos é do dono, com as suas próprias contas.
