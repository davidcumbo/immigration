# Drop zone — credenciais da app nativa

Larga aqui os ficheiros do dono (nunca vão para o Git). Depois corre:

```bash
npm run mobile:apply-secrets
npm run mobile:readiness
```

| Ficheiro neste pasta | Destino |
| --- | --- |
| `google-services.json` | `android/app/google-services.json` |
| `GoogleService-Info.plist` | `ios/App/App/GoogleService-Info.plist` |
| `fcm-service-account.json` | Firebase Admin key → `npm run mobile:put-fcm` (Worker `FCM_SERVICE_ACCOUNT`) |
| `keystore.properties` | `android/keystore.properties` |
| `upload.jks` (ou `.keystore`) | caminho referenciado em `keystore.properties` |

No `.env` da raiz do repo (também gitignored):

```
APPLE_TEAM_ID=
ANDROID_CERT_SHA256=
VITE_GOOGLE_WEB_CLIENT_ID=
VITE_GOOGLE_IOS_CLIENT_ID=
```

Links: Apple Developer, Play Console, Firebase, Google Cloud Credentials — ver a conversa do agente / `docs/mobile-app.md` §4.
