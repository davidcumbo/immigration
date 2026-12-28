# A app nativa (iPhone e Android) — React Native / Expo

A app HIMMIH para iPhone e Android é uma app nativa em React Native
(Expo SDK 58), com uma só base de código para as duas plataformas, em
`apps/mobile/`. Substitui a app Capacitor anterior (o site dentro de uma
WebView), apagada neste PR — ver `docs/adr/0003-react-native-app.md`.

Esta nota diz como está feita, como se constrói, o que só o dono pode fazer
(contas, chaves, lojas) e o que verificar antes de publicar.

## 1. Arquitetura, em cinco decisões

1. **Uma base de código, duas targets.** `apps/mobile/` leva Expo Router
   (`src/app/`, navegação por ficheiros), TypeScript estrito e os mesmos
   tokens de design do site (Inter; fundo preto; acento `#1D9BF0`). Os
   projetos nativos `apps/mobile/ios/` e `apps/mobile/android/` são
   gerados por `npx expo prebuild` e **nunca estão no git**: o CI
   regenera-os com `expo prebuild --clean` antes de cada build, e o
   Expo Go recusa projetos com pastas nativas guardadas. Nunca se
   editam à mão: muda-se o `app.json` e corre-se o prebuild outra vez. Bundle id /
   package: `com.immitrip.himmih` — o mesmo da app Capacitor, para a
   loja continuar a reconhecer a app.
2. **Só o Social.** A app leva só o HIMMIH (feed, Shorts, Panfilo, chat,
   perfil, casos, empregos e alojamento para ver). Ads e Business não
   existem na app. **A app não vende nada**: planos, créditos e
   pagamentos ficam no site.
3. **Worker-first.** Todos os dados passam pela API central
   (`https://immitrip.com/api/*`, Workers) com o token da sessão do
   Supabase Auth no cabeçalho. A app nunca chama o PostgREST direto e
   nunca tem uma service key. Ver `apps/mobile/src/lib/api.ts`.
4. **Offline-first.** SQLite local (`expo-sqlite`): feed, perfil,
   conversas, casos e histórico do Panfilo ficam guardados e legíveis
   sem rede. Likes, comentários, posts e mensagens ficam na outbox e
   enviam-se quando a rede volta (ver `apps/mobile/src/offline/`).
5. **Segurança.** Sessão no SecureStore (keychain iOS / Keystore
   Android), HTTPS apenas, inputs validados no cliente e outra vez no
   Worker, sem dados pessoais nos logs, RLS respeitada.

## 2. Ficheiros

| Onde | O quê |
| --- | --- |
| `apps/mobile/app.json` | Nome, bundle id, permissões (câmara, fotos, microfone, notificações), plugins. |
| `apps/mobile/src/app/` | Rotas (Expo Router): `_layout`, `(tabs)` (Início, Shorts, Panfilo, Chat, Perfil), auth, onboarding, search, compose, post, conversation, cases, jobs, housing, notifications, settings, edit-profile. |
| `apps/mobile/src/theme.ts` | Tokens do site (cores, Inter, escala 28/24/20/18/16/14/12). |
| `apps/mobile/src/lib/` | Cliente da API, Supabase Auth, validação. |
| `apps/mobile/src/offline/` | SQLite (migrações), outbox, sincronização. |
| `apps/mobile/src/state/` | Auth e conectividade. |
| `apps/mobile/ios/`, `apps/mobile/android/` | Projetos nativos gerados por `npx expo prebuild` — **nunca no git** (ver §1). |
| `.github/workflows/mobile.yml` | CI: typecheck + testes, build Android (debug) e build iOS (simulador). |

## 3. Construir e correr

```bash
cd apps/mobile
npm install
npm run typecheck
npm test
npm run start                    # Expo dev server
npm run android                  # emulador / telemóvel Android
npm run ios                      # só num Mac
npm run prebuild                 # regenera ios/ + android/
```

## 4. O que foi apagado (app Capacitor)

Apagado neste PR: `capacitor.config.ts`, `vite.app.config.ts`,
`vite/appHtml.ts` (+ o seu teste), `scripts/mobile-assets.mjs`,
`scripts/mobile-readiness.mjs`, `scripts/mobile-apply-secrets.mjs`,
`scripts/mobile-put-fcm.mjs`, `scripts/app-bundle-check.mjs` (+ teste) e
os scripts `build:app`, `cap:sync`, `mobile:assets`, `mobile:readiness`,
`mobile:apply-secrets`, `mobile:put-fcm` no `package.json` da raiz.

Fica para um comando local (`git rm -r android ios resources/mobile`):
os projetos gerados do Capacitor, 104 ficheiros, quase todos binários,
que a API do GitHub não apaga ficheiro a ficheiro. São inertes depois
deste PR — nada os constrói nem os sincroniza — e o `git rm` é o passo
que os tira do git.

Mantido de propósito: `src/native/`, `src/lib/nativeBridge.ts` e
`worker/appCors.ts` / `worker/appVersion.ts` / `worker/push/` — código
partilhado com a web e lado do servidor. Removê-los é uma refatoração
da web à parte (ver ADR 0003 §7).

As dependências Capacitor ficam instaladas na raiz neste PR para não
dessincronizar o `package-lock.json` (o `npm ci` do CI falhava). No
Cursor/local: `npm uninstall @capacitor/* @capgo/capacitor-social-login
@aparajita/capacitor-secure-storage` e commit do lockfile.

## 5. O que só o dono pode fazer (checklist)

- **Ícone real**: substituir `apps/mobile/assets/icon.png` e o splash
  pelo ícone do HIMMIH (em `public/icons/` no site). Hoje estão os
  ícones do template do Expo.
- **EAS**: preencher o `eas.projectId` em `app.json`; builds e
  submissão com EAS Build/Submit.
- **Apple Developer** (99 USD/ano): App ID `com.immitrip.himmih` com
  Sign in with Apple, Push Notifications e Associated Domains; Team ID.
- **Google Play Console** (25 USD, uma vez): consola, Play App Signing.
- **Firebase**: configs Android/iOS e `FCM_SERVICE_ACCOUNT` no Worker
  (push); chave APNs no Firebase.
- **QA em telemóvel real** iOS e Android, com rede fraca.
- **Sign in with Apple / Google nativo**: hoje só email + palavra-passe.
