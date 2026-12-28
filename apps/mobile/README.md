# HIMMIH TRIP — App nativa (React Native / Expo)

A app do immitrip.com para iOS e Android, a partir da mesma base de código.
Substitui a app Capacitor anterior (o site dentro de uma WebView): esta app
é nativa, offline-first e só leva o Social (HIMMIH). **A app não vende
nada** — Ads, Business, pagamentos e faturas ficam no site.

## Stack

- Expo SDK 58 + React Native 0.88 + TypeScript estrito
- Expo Router (navegação por ficheiros em `src/app/`)
- Supabase Auth (sessão em SecureStore) + API central via Workers
  (`https://immitrip.com/api/*`) — nunca PostgREST direto do cliente
- SQLite local (`expo-sqlite`) + outbox de sincronização
- TanStack Query para a cache do servidor

## Telas (só o essencial)

5 abas: Início (Feed), Shorts, Panfilo, Chat, Perfil. Mais: entrar/criar
conta, onboarding em 3 passos, pesquisa, criar post simples, detalhe do
post, conversa, os meus casos (+ envio de documento por foto), empregos,
alojamento, notificações, definições, editar perfil.

Fora da app (só na web): Ads Manager, Business completo, pagamentos,
admin/estatísticas, formulários longos de visto.

## Design

Os tokens vêm do site (`src/index.css`, `src/lib/typography/tokens.css`):
Inter, fundo preto, acento `#1D9BF0`, hashtag `#F06AA8`, erro sempre
vermelho `#C81E1E`. Layout adaptado a telemóvel: abas em baixo, uma coluna,
botões com pelo menos 48pt. iOS e Android partilham os componentes; as
diferenças (gestos, permissões, teclado, back do Android) vivem em
`Platform.select` e no `app.json`, nunca em ecrãs duplicados.

## Offline-first

- Feed, perfil, conversas, casos e histórico do Panfilo guardados em
  SQLite e legíveis sem rede.
- Likes, comentários, posts e mensagens ficam na outbox e enviam-se
  quando a rede volta (com idempotência e back-off exponencial).
- Imagens comprimidas; vídeos só tocam quando o utilizador pede.

## Segurança

- Só a anon key pública do Supabase vai no bundle; nunca uma service key.
- Sessão no SecureStore (keychain iOS / Keystore Android).
- HTTPS apenas; inputs validados no cliente e outra vez no Worker.
- Sem dados pessoais nos logs; RLS respeitada.

## Comandos

```bash
npm install
npm run typecheck   # tsc --noEmit
npm test            # vitest
npm run start       # Expo dev server
npm run android     # Android (emulador / telemóvel)
npm run ios         # iOS (só num Mac)
```

## Projetos nativos (iOS + Android)

`ios/` e `android/` são gerados por `npx expo prebuild` (Continuous Native
Generation) e **nunca estão no git**: o CI regenera-os com
`expo prebuild --clean` antes de cada build, e o Expo Go recusa projetos
com pastas nativas guardadas. Nunca se editam à mão: muda-se o `app.json`
ou os config plugins e corre-se o prebuild outra vez. Bundle id / package:
`com.immitrip.himmih` (o mesmo da app Capacitor, para a loja continuar
a reconhecer a app).

```bash
npm run prebuild          # gera ios/ + android/
npm run prebuild:android
npm run prebuild:ios
```

## Antes de publicar nas lojas (falta fazer)

- Substituir `assets/icon.png` / splash pelo ícone real do HIMMIH
  (em `public/icons/` no site).
- Preencher o `eas.projectId` em `app.json` e configurar EAS Build/Submit.
- Apple Developer (Team ID) e Google Play Console: contas e chaves do dono.
- Sign in with Apple / Google nativo (hoje só email + palavra-passe).
- QA num telemóvel real iOS e Android, com rede fraca.
