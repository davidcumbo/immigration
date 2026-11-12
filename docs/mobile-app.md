# A app nativa (iPhone e Android)

A app HIMMIH para iPhone e Android é o mesmo código do site, empacotado com o Capacitor e
ligado ao telemóvel pelas suas próprias portas: sessão no keychain/keystore, Sign in with
Apple e Google nativos, ligações universais, notificações push, ecrã de arranque e barra de
estado. Não é um "site dentro de uma app": o pacote (HTML, JavaScript, CSS, as imagens que
importa) viaja com a app; só os dados, as fotografias e as bibliotecas públicas (capas,
canvas, mapas) vêm do site, por HTTPS, como no browser.

Esta nota diz como está feito, como se constrói, o que só o dono pode fazer (contas, chaves,
lojas) e o que verificar antes de publicar. Lê-se antes de tocar em `ios/`, `android/`,
`capacitor.config.ts`, `vite.app.config.ts`, `src/native/` ou `worker/appCors.ts`.

## 1. Arquitetura, em cinco decisões

1. **Um só código.** `src/` é o site e a app. O que muda no telemóvel passa por
   `src/lib/platform.ts` (os endereços) e por `src/lib/nativeBridge.ts` (a ponte). A build do
   site define `__NATIVE_APP__` como `false`: cada ramo nativo desaparece do pacote do site,
   incluindo todos os módulos de `src/native/`.
2. **A WebView tem a sua própria origem.** `capacitor://app.immitrip.com` no iOS,
   `https://app.immitrip.com` no Android (`capacitor.config.ts`). Não é um host na internet; é o
   nome que a app dá aos seus próprios ficheiros. Por isso um `/api/…` relativo falharia: todo
   o endereço da plataforma passa por `platformUrl()`, `mediaSrc()`, `platformSocketUrl()` ou
   `siteUrl()`, e o teste `src/lib/platformUrls.test.ts` recusa qualquer `fetch`, `<img>`,
   `<video>` ou `window.location.origin` que fuja a isso. Na web os helpers não mudam nada.
3. **CORS só para a app, e só num módulo.** `worker/appCors.ts` autoriza exatamente essas duas
   origens — sem credenciais, nunca nas sessões por cookie de Ads e Business, nunca numa
   resposta que defina um cookie, sempre com `Vary: Origin`. O `scripts/security-gate.mjs`
   continua a proibir `Access-Control-Allow-Origin` em todo o resto e verifica os invariantes
   desse módulo. As bibliotecas públicas fixas (capas, canvas, geo, ícones…) passam a ser
   legíveis entre origens (`Cross-Origin-Resource-Policy: cross-origin` e, nos ficheiros
   estáticos, `Access-Control-Allow-Origin: *`), porque a app as desenha a partir da sua origem.
4. **Os pagamentos ficam no site** (o dono, 2026-10-31). A app mostra o plano, o saldo e o
   uso e não vende nada: as ferramentas "Planos" e "Comprar créditos" e a ligação "Comprar
   créditos extra" não existem na app (`CreditsPage.tsx`, `AiUsageBanner.tsx`), e nenhum texto
   aponta para o site — a regra das lojas para bens digitais. O mesmo vale para o pagamento por
   cartão (HandyPay) e para a transferência: a folha "Como queres pagar?", o modal "Créditos e
   planos" do chat, o "+" de um clique, o cancelar da renovação e o regresso do pagamento
   (`useCardChoice`, `useCardMethods`, `AiBuyModal.tsx`, `CreditsPage.tsx`) não fazem nada com
   `nativeBridge() !== null`: nem sheet, nem pedido ao servidor. Quem acrescentar outro ponto de
   compra esconde-o da mesma maneira e escreve o teste com a ponte instalada. Consultas com especialistas e o
   Market são serviços entre pessoas e bens físicos: o checkout do Stripe abre no browser do
   telemóvel (`openSafeExternalUrl` → `Browser.open`).
5. **Segurança "a mais" é a regra.** CSP como `<meta>` na app (`vite/appHtml.ts`, verificada
   contra a do Worker por `src/native/appHtml.test.ts`), sessão no keychain/keystore
   (`src/native/sessionStorage.ts`, nunca sincronizada com a nuvem, sem `allowBackup` no
   Android), `usesCleartextTraffic` desligado, nenhuma navegação fora da WebView
   (`allowNavigation: []` — qualquer outro endereço abre o browser do sistema), tokens só em
   cabeçalhos, nunca em URLs, e o `/api/account/delete` confirma a sessão com o Supabase
   Auth antes de agir.

## 2. Ficheiros

| Onde | O quê |
| --- | --- |
| `capacitor.config.ts` | `appId` `com.immitrip.himmih`, nome `HIMMIH`, origem da WebView, splash, teclado, push. |
| `vite.app.config.ts` + `vite/appHtml.ts` | A build da app (`dist-app/`): um só documento, CSP em `<meta>`, sem `public/`. |
| `src/lib/platform.ts` | `isNativeApp()`, `platformUrl()`, `mediaSrc()`, `platformSocketUrl()`, `siteUrl()`. |
| `src/lib/nativeBridge.ts` | A ponte web↔telemóvel: nula no site; instalada por `src/native/index.ts` antes de a app carregar. |
| `src/native/` | sessão segura, login Apple/Google, ligações, push, versão mínima, barra de estado/splash. |
| `src/components/native/` | `NativeShell` (navega para os caminhos que o sistema pede) e `UpdateRequired`. |
| `worker/appCors.ts` | As duas origens da app; as bibliotecas públicas. |
| `worker/appVersion.ts` | `GET /api/public/app-version`: a versão mínima servida e as páginas das lojas. |
| `worker/push/` + `worker/events/pushEvents.ts` | Registo de dispositivos e envio por Firebase Cloud Messaging. |
| `worker/account/delete.ts` | `POST /api/account/delete`. |
| `worker/account/notifications.ts` | `GET`/`PUT /api/account/notifications`: as preferências de notificação (push, e-mail, categorias). |
| `worker/account/standing.ts` | `GET /api/account/standing`: o estado da conta (publicações recusadas pela moderação), lido como o membro. |
| `scripts/third-party-notices.mjs` | Escreve `dist/third-party.json` (as bibliotecas de código aberto e as licenças) em cada build do site; a app lê-o do site. |
| `supabase/migrations/20261105130000_device_push_tokens.sql` | Tabela e funções do push, e o trigger que anuncia uma notificação. **Aplicada em produção** (2026-11-05+; confirmação 2026-11-12). |
| `supabase/migrations/20261105140000_account_delete_self.sql` | `account_delete_self()`. **Aplicada em produção** (com `account_exit_guard`). |
| `supabase/migrations/20261106100000_notification_preferences.sql` | `notification_preferences` e as funções que o push e o e-mail consultam antes de enviar. **Aplicada em produção.** Suite em CI: `supabase/tests/notification_preferences.sql`. |
| `scripts/mobile-assets.mjs` + `resources/mobile/` | Ícones e splash, gerados a partir de `public/icons/`. |
| `scripts/mobile-well-known.mjs` | `.well-known/apple-app-site-association` e `assetlinks.json`, a partir de variáveis de ambiente. |
| `ios/`, `android/` | Os projetos nativos (gerados pelo Capacitor, com as alterações descritas em §5). |
| `.github/workflows/mobile.yml` | Compila os dois projetos em cada alteração; o `.aab` de release se existirem segredos. |

## 3. Construir e correr

```bash
npm run build:app          # dist-app/ (a build da app; corre o console-isolation e o app-bundle-check sobre ela)
npx cap sync               # copia dist-app/ para ios/ e android/ e atualiza os plugins
npx cap open ios           # Xcode (num Mac)
npx cap open android       # Android Studio
npm run mobile:assets      # regenera ícones e splash (depois de mudar public/icons/)
```

Variáveis da build da app (`.env`, só identificadores públicos): `VITE_SUPABASE_URL`,
`VITE_SUPABASE_ANON_KEY`, `VITE_GOOGLE_WEB_CLIENT_ID`, `VITE_GOOGLE_IOS_CLIENT_ID` e, opcional,
`VITE_SITE_ORIGIN` para apontar uma build de pré-visualização a uma pré-visualização do site.
Sem os ids do Google a app constrói-se sem o botão do Google (fica Apple no iOS e e-mail/palavra-passe).

Para testar a app num browser sem telemóvel: `node <servidor estático> dist-app 4517` e, na página,
definir `window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios' }` antes de a
app carregar (o QA desta sessão fê-lo com o Playwright). Sem essa ponte, `dist-app` comporta-se como o site.

## 4. O que só o dono pode fazer (checklist)

Contas e identificadores — tudo fora do git:

1. **Apple Developer** (99 USD/ano): App ID `com.immitrip.himmih` com *Sign in with Apple*,
   *Push Notifications* e *Associated Domains*; uma chave APNs (`.p8`) para o Firebase; o
   **Team ID** (10 caracteres) para `APPLE_TEAM_ID`.
2. **Google Play Console** (25 USD, uma vez): a app `com.immitrip.himmih`; a *Play App Signing*
   ativa. A **impressão SHA-256** do certificado de upload e a do certificado de assinatura da
   Play vão para `ANDROID_CERT_SHA256` (separadas por vírgula).
3. **Firebase**: um projeto com a app Android (`google-services.json` → `android/app/`) e a app
   iOS (`GoogleService-Info.plist` → `ios/App/App/`; e a chave APNs carregada em *Cloud
   Messaging*). Ambos os ficheiros estão no `.gitignore`. Uma **conta de serviço** com o papel
   *Firebase Cloud Messaging API Admin*; o JSON inteiro é o segredo `FCM_SERVICE_ACCOUNT` do
   Worker (`wrangler secret put FCM_SERVICE_ACCOUNT --config wrangler.worker.jsonc`).
4. **Google Cloud** (o mesmo projeto do Firebase ou o já usado no site): credenciais OAuth do
   tipo *Web* (o id vai para `VITE_GOOGLE_WEB_CLIENT_ID`), *iOS* (`VITE_GOOGLE_IOS_CLIENT_ID`; o
   bundle id `com.immitrip.himmih`) e *Android* (package `com.immitrip.himmih` + SHA-1 do
   certificado; não vai para a build, mas tem de existir).
5. **Supabase › Authentication › Providers**: em *Google*, acrescentar os três ids acima a
   *Authorized Client IDs*; em *Apple*, ativar e acrescentar `com.immitrip.himmih` aos *Client
   IDs* (o login nativo valida o token com a chave pública da Apple; não precisa do segredo do
   serviço web).
6. **Firebase no iOS**: no Xcode, *File › Add Package Dependencies* →
   `https://github.com/firebase/firebase-ios-sdk`, produto **FirebaseMessaging** só. O
   `AppDelegate.swift` já está preparado (`#if canImport(FirebaseMessaging)`); sem o pacote a
   app compila e corre, apenas sem push no iOS.
7. **Cloudflare Turnstile**: acrescentar `app.immitrip.com` aos hostnames do widget usado na
   entrada (`VITE_TURNSTILE_SITE_KEY`). Verificar num telemóvel real que o formulário de e-mail
   e palavra-passe conclui o desafio dentro da app; se o Turnstile não renderizar na WebView,
   o caminho de reserva é o login Apple/Google (nativo, sem Turnstile) e, a prazo, App Attest /
   Play Integrity na gateway.
8. **WAF (regras de `scripts/cloudflare-bot-defense.mjs` + `cloudflare-pro-setup/`)**: a
   WebView envia o user agent normal do Safari/Chrome móvel, por isso não cai nas regras de
   bloqueio. `/.well-known/` (AASA / assetlinks / ACME) tem de saltar o Super Bot Fight Mode —
   regra `[immi-pro] 1d` — senão a Apple e a Google recebem "Just a moment..." e as ligações
   universais nunca verificam. Se a regra 5/5 (*managed challenge* na superfície da app) vier a
   desafiar chamadas `/api/*` da app, isentar pedidos cujo cabeçalho `Origin` seja
   `capacitor://app.immitrip.com` ou `https://app.immitrip.com` nessa regra (um desafio nunca é
   passado por um `fetch`).
9. **Worker (`wrangler.worker.jsonc` › vars)**: `APP_MIN_VERSION` (a versão mais antiga
   servida; `1.0.0` até ser preciso cortar), `APP_STORE_URL_IOS` e `APP_STORE_URL_ANDROID` (as
   páginas das lojas, quando existirem).
10. **Migrações** `device_push_tokens`, `account_delete_self` (+ `account_exit_guard`) e
    `notification_preferences`: **já aplicadas em produção** (confirmado 2026-11-12). O Worker
    deixa de responder `404 *_OFF` nessas rotas. Manter as suites locais a verde após qualquer
    alteração.
11. **Sign in with Apple no iOS exige conta de teste**: a revisão da Apple entra com uma conta
    de teste; criar uma no Supabase (e-mail e palavra-passe) e indicá-la em *App Review
    Information*.

Assinatura e lojas:

- **Android**: criar o keystore de upload no Android Studio (*Build › Generate Signed Bundle*),
  guardá-lo fora do git; `android/keystore.properties` (ignorado) com `storeFile`,
  `storePassword`, `keyAlias`, `keyPassword`. O `build.gradle` assina o release com ele se
  existir. No CI: segredos `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
  `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` — o fluxo `mobile.yml` produz o `.aab`.
- **iOS**: *Xcode › Product › Archive* com a identidade do dono; `aps-environment` passa a
  `production` no arquivo (o Xcode trata disso). O `App.entitlements` já pede os domínios
  associados, o Sign in with Apple e o push.
- **Ficheiros de associação**: `npm run build` (e os scripts de deploy) escreve
  `dist/.well-known/…` quando `APPLE_TEAM_ID` e `ANDROID_CERT_SHA256` existem no ambiente da
  máquina que faz o deploy. Confirmar depois:
  `curl -sI https://immitrip.com/.well-known/apple-app-site-association` → `content-type: application/json`.
- **Versões**: `android/app/build.gradle` (`versionCode`, `versionName`) e, no Xcode,
  `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` — subir ambos em cada envio.

## 5. O que foi alterado nos projetos nativos (para não se perder num `cap add`)

- `android/app/src/main/AndroidManifest.xml`: `allowBackup=false`, `usesCleartextTraffic=false`,
  o *intent-filter* dos App Links (`immitrip.com`, `www.immitrip.com`, `autoVerify`), as
  permissões de câmara, microfone, localização e notificações.
- `android/app/build.gradle`: assinatura de release a partir de `keystore.properties`; `versionName 1.0.0`.
- `ios/App/App/Info.plist`: línguas (pt, en, fr, es), textos de permissão (câmara, microfone,
  localização, fotografias), só retrato no iPhone, `ITSAppUsesNonExemptEncryption=false`.
- `ios/App/App/App.entitlements` (+ `CODE_SIGN_ENTITLEMENTS` no projeto): domínios associados,
  Sign in with Apple, `aps-environment`.
- `ios/App/App/AppDelegate.swift`: registo do token push, com Firebase quando o SDK estiver ligado.
- Ícones e splash em `ios/App/App/Assets.xcassets` e `android/app/src/main/res` (gerados).

## 6. Como as peças funcionam

- **Arranque** (`src/main.tsx`): na app, `startNative()` instala a ponte (sessão no keychain,
  providers de login, push, ligações, versão mínima, barra de estado) e só depois carrega a
  superfície social — sempre a social, seja qual for o nome da origem.
- **Sessão** (`src/lib/supabase.ts`): o adaptador de storage é o do keychain/keystore na app;
  o mesmo pacote aberto num browser mantém o localStorage da web.
- **Entrar** (`src/pages/AuthPage.tsx`): na app aparecem *Continuar com a Apple* (iOS) e
  *Continuar com o Google*, ambos nativos, terminando em `supabase.auth.signInWithIdToken`. O
  OAuth por redireção do site não é usado na app.
- **Ligações**: externas abrem no browser do sistema; as do site que o SO entrega à app
  (ligações universais / App Links, toque numa notificação) tornam-se navegações
  (`src/native/paths.ts` decide o que é um ecrã: nunca `/api`, `/media`, `/auth`, os handoffs
  de Ads/Business).
- **Ads e Business** na app abrem os sites respetivos no browser: as sessões por cookie são da web.
- **Push**: pedido de permissão ao primeiro login; `POST /api/push/register` com o token do
  dispositivo; a base de dados, ao escrever uma notificação, anuncia-a ao Worker pelo canal
  assinado de eventos; o Worker envia por FCM (Android nativamente, iOS via APNs do Firebase) e
  esquece tokens mortos. Notificações agendadas para mais tarde não são anunciadas na inserção.
- **Versão mínima**: `GET /api/public/app-version` ao arrancar e ao voltar ao primeiro plano
  depois de uma hora; abaixo de `APP_MIN_VERSION` a app mostra `UpdateRequired` com a loja.
  Uma verificação falhada (sem rede) nunca bloqueia.
- **Apagar a conta**: Definições › Conta › Eliminar conta → escrever a palavra → o Worker confirma
  a sessão com o Supabase Auth, chama `account_delete_self()` como o membro (apaga o que uma
  eliminação em cascata apagaria, limpa referências, anonimiza o perfil, remove identidades,
  sessões e fatores MFA e bane o utilizador com o e-mail substituído por um tombstone) e depois
  remove os ficheiros do membro do R2. O mesmo botão existe no site.
  **Retenção (regra do dono, 2026-11-06):** um especialista com serviços confirmados por realizar
  (reservas `approved` cujo fim ainda não passou) não pode eliminar nem desativar a conta até ao fim
  do último. A função recusa com HTTP 409 `confirmed_services` antes de tocar em nada, o Worker
  responde `409 CONFIRMED_SERVICES` e **não apaga os ficheiros**, e o ecrã explica o motivo e a data
  antes de a pessoa escrever a palavra. Convém confirmar com as regras das lojas (Apple 5.1.1(v)):
  a eliminação existe e é pedida dentro da app, só fica retida enquanto houver serviços confirmados.
- **Sem Service Worker, sem prompt de instalação, sem DeployFreshness** na app: o pacote está
  no telemóvel, as atualizações vêm das lojas.

## 7. Antes de submeter às lojas

- Todas as portas verdes: `npm run lint`, `npm run lint:worker`, `npm run security:check`,
  `npm test`, `npm run build`, `npm run build:app`.
- Migrações de push / apagar conta / preferências já em produção; `FCM_SERVICE_ACCOUNT` e as
  vars do Worker definidas; o Worker publicado com `worker/appCors.ts` (sem isso a app não lê a
  API). `APPLE_TEAM_ID` + `ANDROID_CERT_SHA256` no ambiente de deploy para escrever
  `dist/.well-known/…`; confirmar que AASA e assetlinks respondem **200 JSON** sem desafio WAF.
- Num iPhone e num Android reais: entrar com Apple/Google e com e-mail; feed, stories, Shorts,
  chat (WebSocket), Panfilo.ai (streaming), upload de avatar e de uma story, uma ligação
  universal (`https://immitrip.com/post/…` abre a app), uma notificação, apagar uma conta de teste.
- Apple: *App Privacy* (dados recolhidos: contacto, conteúdo do utilizador, identificadores,
  localização quando pedida), a conta de teste, a URL de privacidade `https://immitrip.com/privacy`,
  a declaração de que não há compras dentro da app.
- Google: *Data safety* com os mesmos dados; o formulário de *Permissions* para câmara,
  microfone e localização; `targetSdk 36`.
