# Trust, moderation, and safety — ship checklist

This is the order for landing the local trust stack. Nothing in this list is on `origin/main` until the matching pull request is merged and production is deployed from that tip.

## Gate before any trust pull request

1. Merge the Vite 6.4.6 fix. `origin/main` currently fails Static checks on the Vite 6.4.5 advisory.
2. A trust pull request may sit on that Vite branch so its own Static checks use 6.4.6. Retarget it to `main` only after the Vite fix is on `main`.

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
| 12 | Staff trust board, including frozen topics | strikes, appeals, queue, shadowban, unfreeze |
| 13 | Standing cache keys on sends and reads (#768) | `dm_sent`, content reach, Home refilter |
| 14 | External video insert requires the signed Worker check (#769) | a direct post insert cannot skip the existence check |
| 15 | Appeal form hides after the one appeal | account status |

## Production proof

- `git rev-parse HEAD` equals `origin/main`.
- Worker and Pages serve that SHA.
- `node scripts/verify-turnstile-published.mjs --live` exits 0.
- `#root` mounts on immitrip.com.
- A private document URL older than 5 minutes is refused.
- Settings account status shows the trust level and the appeal form.

## Still open

`origin/main` is still the pre-trust tip. Pull request #769 stacks the signed external video insert check on the standing cache keys. This branch hides the appeal form after the one appeal is used. Nothing in this list is in production. `TRUST_JOBS` stays off until its migration is applied and the flag is turned on. `FEED_COUNTER_FLUSH` is already on.
