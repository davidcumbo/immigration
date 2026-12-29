# Trust, moderation, and safety — ship checklist

This is the order for landing the local trust stack. Nothing in this list is on `origin/main` until the matching pull request is merged and production is deployed from that tip.

## Gate before any trust pull request

`origin/main` already has Vite 6.4.6. Do not land the old Vite pull request: it would roll `package.json` back over the feed, ads/business, and React Native work now on `main`.

## Land one piece at a time

After each merge: deploy the Workers that changed, then Pages `immi7`, then the console when admin UI changed, then apply that piece’s migrations, then smoke the live site.

| Order | Piece | What it closes |
|---|---|---|
| 1 | Trust levels and DM caps (#779) | C1 flood window |
| 2 | Redis standing cache and level-up cron (#780) | trust keys, fail-closed DM gate |
| 3 | Signed URL TTL 5 minutes (#782) | C5 |
| 4 | L0 gates, badge strikes, account appeal (#783) | new-account limits, badge loss, one appeal |
| 5 | Comment AI enforce and comment shadowban (#784) | C3 |
| 6 | Post, story, and Short shadowban (#785) | author still sees the item |
| 7 | DM second link, dating match DM (#786) | link and match gates |
| 8 | Topic freeze, external video check (#787) | group and video gates |
| 9 | Service badge, specialist private docs (#788) | C2 and C4 |
| 10 | Business job, legal, product, accommodation gates (#789) | tax ID, domain email, L3 legal, seller freeze |
| 11 | R2 `w400` / `w1080` (#790) | feed and thumb siblings |
| 12 | Staff trust board, including frozen topics (#791) | strikes, appeals, queue, shadowban, unfreeze |
| 13 | Standing cache keys on sends and reads (#792) | `dm_sent`, content reach, Home refilter |
| 14 | External video insert requires the signed Worker check (#793) | a direct post insert cannot skip the existence check |
| 15 | Appeal form hides after the one appeal (#794) | account status |
| 16 | `/account-status` shows each lock’s reason and end | account status page |
| 17 | Level 0 cannot publish a post, story, or Short | L1 publish gate |
| 18 | Events, accommodation, and products start at level 2 | L2 create gate |
| 19 | A new-account DM with a chat-app link is queued | chat-app scam signal |
| 20 | A frozen topic costs its owner the right to create topics | topic owner score |
| 21 | A finished consultation is rated before the next booking; a low average is queued | consultation rating |
| 22 | A chat-app payment redirect is queued; dating cards carry no specialist badge | payment redirect and dating badge |
| 23 | Feed video keeps the still and a muted preview of at most 10 seconds | feed video preview |
| 24 | A level 0 direct message cannot carry a link | L0 no link |
| 25 | A topic owner can delete a message in that topic | topic moderation |
| 26 | A legal bookable service lists what it includes and what the client brings | legal service terms |
| 27 | A topic owner can remove a member from that topic; the member stays in the group and no longer sees that topic | topic kick |
| 28 | A topic owner can mute a member in that topic | topic mute |
| 29 | A post that carries a link is queued and classified | post link review |
| 30 | A legal bookable service lists what it excludes | legal service excludes |
| 31 | A topic owner can close that topic | topic close |
| 32 | A legal bookable service stays unpublished and opens a review row | legal service queue |
| 33 | The trust board says a queued legal service stays in service review | staff legal queue |
| 34 | A specialist article stays unpublished and opens a review row | article review |
| 35 | Audio posts and group messages obey the account standing | worker write gates |
| 36 | A story video upload starts only when the account may publish | story upload gate |
| 37 | Finishing a story or Short upload, and its poster, checks standing | publish finish gate |
| 38 | A repost and an external video check wait until the account may publish | repost and video gate |
| 39 | A direct-message reaction checks the messaging standing | DM reaction gate |
| 40 | A story or Short upload part checks standing | upload part gate |
| 41 | A story image upload checks standing | story image gate |
| 42 | An accommodation photo waits until the account is level 2 | accommodation photo gate |
| 43 | A chat or group photo checks the matching standing | chat photo gate |
| 44 | A voice note upload checks comment standing | voice note gate |
| 45 | A publicity screen waits until the account may publish | publicity screen gate |
| 46 | Publicity media waits until the account may publish | publicity bucket gate |
| 47 | A group-message reaction checks comment standing | group reaction gate |
| 48 | A direct-message reaction cannot skip messaging standing in the database | DM reaction standing |
| 49 | A comment cannot skip comment standing in the database | comment standing |
| 50 | A group message cannot skip comment standing in the database | group message standing |
| 51 | A business profile image waits until the account may publish | business profile image gate |
| 52 | A dating like or participation cannot skip a dating restriction | dating standing |
| 53 | A service cannot skip a service restriction | service standing |
| 54 | A menu service cannot skip a service restriction | menu service standing |
| 55 | An event cannot skip a post restriction | event standing |

## Production proof

- `git rev-parse HEAD` equals `origin/main`.
- Worker and Pages serve that SHA.
- `node scripts/verify-turnstile-published.mjs --live` exits 0.
- `#root` mounts on immitrip.com.
- A private document URL older than 5 minutes is refused.
- Settings account status shows the trust level and the appeal form, and hides the form after the one appeal is used.

## Still open

The open stack starts at #779 on current `main`. Later slices stay local until the pull request before them is green. The appeal form also stays hidden when standing cannot be read, so a failed read does not offer an appeal. Nothing in this list is in production. Landing still needs an explicit merge, one pull request at a time, starting with #779. `TRUST_JOBS` stays off until its migration is applied and the flag is turned on. `FEED_COUNTER_FLUSH` is already on. Posts stay pending while `post_moderation_enabled` is on.
