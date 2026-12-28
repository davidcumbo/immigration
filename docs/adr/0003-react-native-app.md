# ADR 0003 — App nativa em React Native (Expo), a substituir o Capacitor

Data: 2026-12-28. Decisão do Davi: "Apague o atual e crie o native de
forma responsivo e altamente profissional, sem fugir do design real,
performance e segurança cibernética de acordo com as regras de software
engineering. Deve funcionar offline". E ainda: iOS e Android, as duas
plataformas, a partir da mesma base de código.

## Contexto

A app anterior era o site empacotado com o Capacitor (WebView com o bundle
`dist-app/`, projetos `ios/` e `android/` gerados, `capacitor.config.ts`,
`vite.app.config.ts`, `src/native/`). Funcionava, mas era o site dentro de
uma app: mais lenta, mais pesada e com offline limitado — o que pesa em
África, com rede fraca, que é o público do immitrip.

O plano de telas (2026-12-28) já tinha fixado: só o essencial na app
(5 abas: Início, Shorts, Panfilo, Chat, Perfil), a web fica para gerir e
pagar, e a app não vende nada.

## Decisão

- **React Native com Expo SDK 58 + TypeScript estrito**, em
  `apps/mobile/` (o repo já tem `apps/ai`, por isso `apps/` é a
  convenção). Navegação com Expo Router (`src/app/`).
- **As duas targets geradas, nunca no git**: `apps/mobile/ios/` e
  `apps/mobile/android/`, gerados por `npx expo prebuild` (Continuous
  Native Generation) — o CI regenera-as com `expo prebuild --clean`
  antes de cada build. Nunca se editam à mão, nunca se guardam no repo:
  o Expo Go recusa projetos com pastas nativas guardadas (decisão do
  Davi, Opção A, 2026-12-28 — ver "Follow-up" no fim). Bundle id / package
  `com.immitrip.himmih` — o mesmo da app Capacitor, para a loja
  continuar a reconhecer a app.
- **Design do site, adaptado**: tokens de `src/index.css` e
  `src/lib/typography/tokens.css` (Inter; fundo preto; acento `#1D9BF0`;
  hashtag `#F06AA8`; erro sempre vermelho). Uma coluna, abas em baixo,
  botões com pelo menos 48pt.
- **Worker-first**: todos os dados passam pela API central
  (`https://immitrip.com/api/*`) com o token da sessão. Nunca PostgREST
  direto do cliente, nunca service key no bundle.
- **Offline-first**: SQLite local (`expo-sqlite`) + outbox com
  idempotência e back-off exponencial. Feed, perfil, conversas, casos e
  histórico do Panfilo legíveis sem rede.
- **Segurança**: Supabase Auth, sessão no SecureStore (keychain iOS /
  Keystore Android), HTTPS apenas, validação no cliente e no Worker,
  sem dados pessoais nos logs, RLS respeitada.

## O que foi apagado (e o que ficou)

Apagado neste PR: `capacitor.config.ts`, `vite.app.config.ts`,
`vite/appHtml.ts` (+ teste), `scripts/mobile-assets.mjs`,
`scripts/mobile-readiness.mjs`, `scripts/mobile-apply-secrets.mjs`,
`scripts/mobile-put-fcm.mjs`, `scripts/app-bundle-check.mjs` (+ teste),
scripts `build:app`, `cap:sync`, `mobile:assets`, `mobile:readiness`,
`mobile:apply-secrets`, `mobile:put-fcm`.

Fica para `git rm -r android ios resources/mobile` no Cursor/local:
os projetos gerados do Capacitor (104 ficheiros, quase todos binários)
— a API do GitHub não os apaga ficheiro a ficheiro. São inertes depois
deste PR: nada os constrói nem os sincroniza.

Mantido de propósito: `src/native/`, `src/lib/nativeBridge.ts`,
`worker/appCors.ts`, `worker/appVersion.ts`, `worker/push/`. São código
partilhado com a web e lado do servidor; o security gate verifica o
`appCors.ts` e a web ainda importa `src/native/` em ramos que o build
do site dobra para fora. Removê-los é uma refatoração da web à parte.

Dependências Capacitor ficam instaladas na raiz neste PR para não
dessincronizar o `package-lock.json` (o `npm ci` do CI falhava).
Follow-up no Cursor/local: `npm uninstall` dos pacotes Capacitor e
commit do lockfile.

## Alternativas consideradas

- **Manter o Capacitor**: zero trabalho, mas continua lento e com
  offline fraco. Rejeitado pelo Davi.
- **Flutter / Dart**: mais rápido em telemóveis fracos, mas outra
  linguagem e reescrever tudo. Rejeitado para já: a equipa e o código
  são TypeScript/React.
- **Nativo (Swift + Kotlin)**: o mais rápido, mas duas apps para manter.
  Rejeitado: uma só pessoa + Muse.

## Riscos

- Os projetos `ios/`/`android/` gerados precisam de um `pod install` /
  Gradle real para provar que compilam: o CI faz os dois (ver
  `.github/workflows/mobile.yml`). iOS só compila num runner macOS.
- `npm install` na raiz do `apps/mobile` precisou de `--legacy-peer-deps`
  uma vez (react-dom 19.3.1 vs react 19.3.0); resolvido ao fixar o React
  em 19.3.1 e com o `package-lock.json` da app. Um `npm ci` limpo foi
  verificado localmente.
- Sign in with Apple/Google nativo ainda não existe (só email +
  palavra-passe). Ícone/splash ainda são os do template do Expo.
- Push (FCM) ainda não está ligado na app nova: o Worker e a tabela
  `device_push_tokens` existem, falta o registo do dispositivo no
  arranque (follow-up).

## Estado

PR #774 merged para `main` em 2026-12-28 (merge commit `3071d8d`,
CI 8/8 verde). CI: typecheck + testes, build Android (debug) e build
iOS (simulador). Sem publicação nas lojas.

## Follow-up 2026-12-28 — pastas nativas fora do git (Opção A, Expo Go)

Decisão do Davi: tirar `apps/mobile/ios/` e `apps/mobile/android/` do
repo, para a app correr no Expo Go no iPhone dele. Regra, guardada em
MEMORY.md: **as pastas nativas são GERADAS, nunca guardadas** —
`npx expo prebuild` regenera-as, o CI já o faz com `--clean`, e o Expo
Go recusa projetos com pastas nativas guardadas. A rota paga (Apple
Developer, 99 USD/ano, EAS development build) fica só para o
TestFlight / lojas, mais tarde.
