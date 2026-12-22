# Trust, moderation, and safety — ship checklist

This is the order for landing the local trust stack. Nothing in this list is on `origin/main` until the matching pull request is merged and production is deployed from that tip.

## Gate before any trust pull request

1. Merge the Vite 6.4.6 fix. `origin/main` currently fails Static checks on the Vite 6.4.5 advisory.
2. Do not push the trust branches while that advisory is still on `main`.

## Land one piece at a time

After each merge: deploy the Workers that changed, then Pages `immi7`, then the console when admin UI changed, then apply that piece’s migrations, then smoke the live site.

| Order | Piece | What it closes |
|---|---|---|
| 1 | Trust levels and DM caps | C1 flood window |
| 2 | Redis standing cache and level-up cron | trust keys, fail-closed DM gate |
| 3 | Signed URL TTL 5 minutes | C5 |
| 4 | L0 gates, badge strikes, account appeal | new-account limits, badge loss, one appeal |
| 5 | Comment AI enforce and comment shadowban | C3 |
| 6 | Post, story, and Short shadowban | author still sees the item |
| 7 | DM second link, dating match DM | link and match gates |
| 8 | Topic freeze, external video check | group and video gates |
| 9 | Service badge, specialist private docs | C2 and C4 |
| 10 | Business job, legal, product, accommodation gates | tax ID, domain email, L3 legal, seller freeze |
| 11 | R2 `w400` / `w1080` | feed and thumb siblings |
| 12 | Staff trust board | strikes, appeals, queue, shadowban |

## Production proof

- `git rev-parse HEAD` equals `origin/main`.
- Worker and Pages serve that SHA.
- `node scripts/verify-turnstile-published.mjs --live` exits 0.
- `#root` mounts on immitrip.com.
- A private document URL older than 5 minutes is refused.
- Settings account status shows the trust level and the appeal form.

## Still local

The integration branch `cursor/trust-integrate-fe02` holds the pieces above. It is not pushed while the Vite advisory is still on `main`.
