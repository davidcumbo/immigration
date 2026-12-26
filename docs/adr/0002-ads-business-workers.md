# ADR 0002 — Two more Workers: `immigration-ads` and `immigration-business`

**Date:** 2026-12-26
**Status:** Accepted (Phase 1 — ownership split, no cutover)
**Context:** Audit in §1 below (repo `davidcumbo/immigration`, commit `00e1364`, 2026-12-26).
**Goal:** separate Ads and Business into their own Workers without changing behaviour, so a fault, a deploy or a traffic spike in one cannot take down the other — and so the money data (campaigns, billing, product sales, job creation, travel cases) is isolated from the social feed.

## 1. Audit — what Ads and Business are today

Everything below was read from the code on `main` (`00e1364`). No route was invented.

### 1.1 Ads — the gateway already exists

- `worker/ads/api.ts` (43 116 bytes): `handleAdsRequest`, routes under `/api/ads/*` —
  session, SSO exchange/logout, creatives upload / upload-video, billing
  deposit/methods/confirm, transfer-evidence (record/photo/delete),
  `/api/ads/rpc/*` with an allowlist of ~60 RPCs (`ads_bootstrap`,
  `ads_list_campaigns`, `ads_create_account`, `ads_save_campaign`,
  `ads_submit_campaign`, `ads_admin_*`, `ads_request_manual_deposit`,
  `ads_list_leads`, …). Only `/api/ads/sso/start` on the social host stays
  reachable from `immitrip.com` — the handler itself decides by host
  (`worker/ads/hosts.ts`, `surfaceForUrl`); the Pages proxy preserves the
  original URL across the service binding, so host isolation survives the move.
- Auth: cookie session, CSRF, per-category rate limits (`ADS_RATE_LIMITS`),
  user RPCs with the user's own Ads access token; service RPCs via
  `adsServiceRpc` (service-role key) for `ads_sso_redeem`,
  `ads_register_media_asset`, `ads_register_video_asset` only.
- Billing: `worker/billing/payments/ads.ts` (card deposits, HandyPay).
  Transfer evidence: `worker/transferEvidence.ts` (shared with Social and Business).
- `env` accesses in the gateway: `MEDIA`, `IMAGES`, `SIGNING_SECRET`,
  `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` — nothing
  else. No `CLOUDFLARE_API_TOKEN`, no `CF_AI_GATEWAY_TOKEN`, no Hyperdrive,
  no queues, no crons in the Ads closure.
- What is NOT `/api/ads/*` and stays in `immigration`: `adsServiceRpc` calls
  the monolith makes itself — `ads_record_site_conversion`,
  `ads_ingest_events_v2`, `ads_report_unit`, `ads_inventory_preview`
  (worker/index.ts) — and the payment sweep cron (see §4).

### 1.2 Business — the gateway already exists, and it is not just an advertiser panel

- `worker/business/api.ts` (70 985 bytes): `handleBusinessRequest`, routes under
  `/api/biz/*` (NOT `/api/business/*` — `/api/business/suggestions` is an
  unrelated social route that stays in `immigration`) — session, SSO
  exchange/logout, talent CV, partners/market/org images, Panfilo
  desk/stream/turn/conversation/reset/tool/media, billing card/methods/confirm,
  transfer-evidence, `/api/biz/rpc/*` with an allowlist of ~140 RPCs
  (`business_bootstrap`, `business_get_organization`, `business_talent_*` jobs,
  `business_ads_*`, `business_partner_*`, `business_market_*` listings/orders,
  `business_relocation_*` cases/tasks/notes, `business_plan_*`,
  `business_panfilo_*`, `business_admin_*`). Service RPCs allowed:
  `platform_sso_redeem`, `ads_register_media_asset`.
- Business covers product sales, job creation, travel-case tracking (legal and
  work cases), partners, plans and the Panfilo desk — sold and paid for on its
  own web host (`business.immitrip.com`), never in the app. That is why it gets
  its own Worker rather than sharing the Ads one: the money and the sensitive
  case data are separated from the ad-serving traffic, and either product can
  later be sold or scaled alone.
- `env` accesses in the gateway: same as Ads, plus `CASE_SESSION` (Panfilo
  case desk only, worker/business/api.ts ~634). Same absence of AI tokens,
  Hyperdrive, queues and crons in the non-Panfilo closure.
- Business rollout flags are all OFF (`business.enabled`,
  `business.talent.enabled`, `business.partners.enabled`,
  `business.adsIntegration.enabled`, `business.plans.enabled`,
  `business.panfilo.enabled` — DB flags, not wrangler vars).

### 1.3 Frontend — already Worker-first (unlike the feed)

- `src/ads/` 77 files, `src/business/` 148 files. A scan of all 179 non-test
  `.ts`/`.tsx` files found **zero direct PostgREST reads**: the 3 `.from(`
  hits are `Array.from` ( `src/ads/PlacementPreview.tsx`,
  `src/ads/ui.tsx`, `src/business/ui.tsx` ). Only 5 files call `/api/` at
  all: `src/ads/api.ts` (only `/api/ads/*`), `src/business/api.ts` (only
  `/api/biz/*`), `src/business/pages/PanfiloCaseDesk.tsx`,
  `src/business/panfilo/stream.ts`, `src/business/talent/ApplicationView.tsx`.
- Contrast with the feed audit (ADR 0001): 642 direct PostgREST reads in 132
  files bypassing the Worker. Ads/Business have no such bypass, so this split
  needs **no frontend change** — the clients already go through the Worker,
  and the Pages proxy keeps the same URLs.

### 1.4 Shared vs own

- Shared (one Supabase project, one account, same bindings): auth (local ES256
  + denylist), users, Supabase, KV `CACHE_KV`, R2 `MEDIA`
  (`immigration-media`), Cloudflare Images, the RateLimiter Durable Object
  (cross-script binding to `immigration`), the payments module
  (`worker/billing/payments/`), transfer evidence, the SSO core.
- Ads-only: `worker/ads/` gateway + `ADS_RATE_LIMITS` + `ads_*` RPC allowlist.
- Business-only: `worker/business/` gateway + `BUSINESS_RATE_LIMITS` +
  `business_*` RPC allowlist + `CASE_SESSION` (Panfilo, Phase 2).
- The two gateways are structurally separated already (different cookie sealed
  with a different key, different grants table with an audience check,
  different RPC allowlist — `worker/business/api.ts` header). Nothing in one
  can read or act on the other's session.

## 2. Decision

1. **Two new Workers, same account, same Supabase project.**
   - `immigration-ads` (`worker-ads/`, `wrangler.ads.jsonc`) — Ads only:
     serves `/api/ads/*`.
   - `immigration-business` (`worker-business/`, `wrangler.business.jsonc`) —
     Business only: serves `/api/biz/*` (products, jobs, cases, partners,
     plans, billing).
   - `/api/business/suggestions` **stays in `immigration`** — it is a social
     route, not a Business route.

2. **Shared code, not copied code.**
   Both new Workers import the existing gateways from `../worker/ads/api.ts`
   and `../worker/business/api.ts` (single source of truth). The only new
   shared module is `worker/sharedWorkerDeps.ts`: the small helpers the
   monolith hands to both gateways (SECURITY_HEADERS + CSP, `json`,
   `readBoundedBody`/`readBoundedJson`, `allowRateLimit`, `clientIp`,
   `buildPaymentsDeps`, `getUserIdFresh`) — extracted from `worker/index.ts`,
   verbatim except for the adaptations noted in its header. The monolith's
   `worker/index.ts` is NOT imported: that would drag its whole 17 945-line
   program into each new Worker. The CSP constant and the body readers are
   copied verbatim into the shared module (documented sync debt, §5); the
   feed precedent (`worker-feed/auth.ts`) is followed for auth.
   No other file is physically moved in this PR.

3. **No cutover in this PR — gates off.**
   The Pages proxy (`functions/api/[[path]].ts`) routes `/api/ads/*` to ADS
   and `/api/biz/*` to BUSINESS only when the vars `ADS_OWNER` /
   `BUSINESS_OWNER` (in `wrangler.jsonc`, Pages vars) are `"on"`. They ship
   as `"off"`, exactly like `FEED_FANOUT_OWNER=off` in ADR 0001. The cutover
   is a separate PR that flips one gate at a time (after the Workers are
   deployed, secrets set, and verified) — flipping a gate needs only a Pages
   redeploy. Until then `immigration` serves every Ads/Business route as today.
   A 5xx from a new Worker falls back to `immigration`; a 404 passes through
   untouched (the route does not exist on that host).

4. **Panfilo.ai for business stays in `immigration` in Phase 1.**
   `worker-business` passes `panfilo: undefined` — the gateway was designed
   for this (`worker/business/api.ts` `panfiloDeps()` answers 503 "Panfilo.ai
   is not available right now."). The proxy routes `/api/biz/panfilo/*` to
   `immigration` instead, so Business Panfilo keeps working from the monolith.
   Moving it means moving the journey model chain (`worker/ai/turn.ts`), the
   `AI_ASSISTANT` Durable Object, the Panfilo queues
   (`panfilo-ai-chat-realtime`, `panfilo-ai-documents`) and the `CASE_SESSION`
   Durable Object — a Phase 2 cutover item. `CASE_SESSION` is already bound
   in `wrangler.business.jsonc` (cross-script, to `immigration`) so that move
   needs no wrangler change; `AI_ASSISTANT` and the queues stay unbound until
   then. The `src/business/panfilo/stream.ts` client keeps calling the same
   URL — it never knows which Worker answers.

5. **Auth: local ES256 verification, same as production — plus the fresh confirmation for money.**
   `getUserId` is `getFeedUserId` (worker-feed/auth.ts — the production
   `AUTH_REMOTE_CHECK=local` mode: signature + expiry + KV denylist, no Auth
   call). `getUserIdFresh`, used by the card-payment seam, reproduces the
   monolith's semantics (local verify + denylist + 60 s per-isolate digest
   cache + `GET /auth/v1/user`, 10 s timeout) in
   `worker/sharedWorkerDeps.ts`. The monolith's in-flight joining map is not
   reproduced — two concurrent fresh checks for the same token each confirm
   on their own (correct, one extra Auth call under a burst). No "shared" /
   "always" remote-check modes and no KV shared verdict: those stay in
   `immigration`.

6. **What stays in `immigration` in Phase 1 (not moved, not duplicated).**
   - The site conversion / ingest / report / inventory-preview calls
     (`adsServiceRpc` from worker/index.ts) and the payment sweep cron
     (`worker/billing/payments/sweeper.ts`, `3-59/5` in `scheduled()`): the
     sweep settles Ads and Business payments too. Moving it is a Phase 2
     cutover item — it must move in the same change that removes it from
     `immigration`'s `scheduled()`, or payments get swept twice.
   - `GET /api/feed/page`, all social routes, auth, chat, Panfilo (social).
   - The `business.*` rollout flags (DB flags, all OFF).

## 3. Secrets (values only Davi can put — never in the repo, never in this PR)

| Secret | immigration-ads | immigration-business |
|---|---|---|
| `SUPABASE_ANON_KEY` | required (user RPCs) | required (user RPCs) |
| `SUPABASE_SERVICE_ROLE_KEY` | required (`ads_sso_redeem`, media asset registration) | required (`platform_sso_redeem`, media asset registration) |
| `SIGNING_SECRET` | required (Ads session seal) | required (Business session seal) |
| `HIMMIH_PAY` | optional — card deposits fail CLOSED without it | optional — plans/credits fail CLOSED without it |
| `HIMMIH_PAY_WEBHOOK_SECRET` | optional (with `HIMMIH_PAY`) | optional (with `HIMMIH_PAY`) |
| `HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS` | optional (rotation only) | optional (rotation only) |

Set with `wrangler secret put <NAME> --config wrangler.ads.jsonc` /
`--config wrangler.business.jsonc`. The values cannot be read from the
Cloudflare API (it returns names only) and do not exist in any VM — same
blocker as the feed Workers (ADR 0001). The deploy order is Workers (with
secrets) first, Pages after: binding Pages to a Worker that does not exist
yet fails the Pages deploy.

## 4. Files in this PR

- `docs/adr/0002-ads-business-workers.md` (this file)
- `wrangler.ads.jsonc`, `wrangler.business.jsonc`
- `worker-ads/index.ts`, `worker-ads/tsconfig.json`
- `worker-business/index.ts`, `worker-business/tsconfig.json`
- `worker/sharedWorkerDeps.ts` (new shared module, §2.2)
- `wrangler.jsonc` (Pages): bindings `ADS`, `BUSINESS`; vars `ADS_OWNER`,
  `BUSINESS_OWNER` = `"off"`
- `functions/api/[[path]].ts`: route `/api/ads/*` → ADS, `/api/biz/*` →
  BUSINESS (except `/api/biz/panfilo/*` → API), 5xx fallback to API
- `package.json`: scripts `cf:deploy:ads`, `cf:deploy:business`, `lint:ads-business`
- `tsconfig.json`: exclude `worker-ads`, `worker-business` (lesson from the
  feed CI failure — PR #772: the root `lint` never type-checked the new
  Workers until the exclude was added)
- `scripts/security-gate.mjs`: `worker-ads/index.ts` and
  `worker-business/index.ts` added to `SERVICE_KEY_READERS` (both Workers
  read the service key via `adsServiceRpc` / `businessServiceRpc`, as the
  monolith already did; the gate only scans `worker/`, so like the
  `worker-feed-fanout/index.ts` entry this documents the reviewer decision)

NOT in this PR (GitHub App lacks the `workflows` permission, 403 — same as
PR #772): `.github/workflows/deploy-workers.yml` 6 → 8 Workers. It is kept in
the snapshot and applied separately via the browser, before the first
production deploy of the new Workers. Manual deploy with
`npm run cf:deploy:ads` / `cf:deploy:business` still works without it.

## 5. Risks and known gaps

- **Sync debt on the copied helpers.** `SECURITY_HEADERS` + CSP,
  `readBoundedBody`/`readBoundedJson`, `allowRateLimit`, `json` and
  `clientIp` are verbatim copies from `worker/index.ts` in
  `worker/sharedWorkerDeps.ts`. If the monolith changes them, the copies must
  change too — the same debt the feed's `worker-feed/auth.ts` carries for the
  ES256 verifier. Phase 2 should extract them once (e.g. have
  `worker/index.ts` import the shared module) instead of copying again.
- **No staging.** Confirmed: no staging Workers/Pages, only `immi7`. The
  gates (`ADS_OWNER`/`BUSINESS_OWNER` off) are the safety net: the new
  Workers take no traffic until the cutover PR.
- **Service key in two more Workers.** Both new Workers hold
  `SUPABASE_SERVICE_ROLE_KEY`, as the monolith already did for the same
  calls. The key is never sent to the browser and is only used for the two
  service RPCs named in §3. `security-gate.mjs` does not scan `worker-ads/` /
  `worker-business/` (same gap as `worker-feed*/` in ADR 0001) — widen the
  gate in a follow-up.
- **CI does not run `lint:ads-business`.** Same gap as the feed (`lint:feed`
  was never added to CI). The root `lint` would fail on the new Workers only
  if they were NOT excluded — the exclude added here prevents that, but it
  also means CI never type-checks them. Add `lint:ads-business` (and
  `lint:feed`) to the Static checks workflow in a follow-up.
- **Panfilo split is the hard part.** The model chain, the AI Durable Object
  and the queues are the most entangled piece of Business; Phase 2 must move
  them together, with the Business Panfilo flags still OFF until verified.
- **Double sweep risk at cutover.** The payment sweep must be removed from
  `immigration`'s `scheduled()` in the same change that enables it in a new
  Worker, or Ads/Business payments get swept twice.
- **Not confirmed:** which of the 594 Supabase migrations are applied in
  production (no Supabase read access); the exact `business_*` RPC list was
  counted from the allowlist (~140), not from the database; Cloudflare
  Stream is not involved (videos are not an Ads/Business concern).

## 6. Phase 2 follow-ups (not this PR)

1. Cutover PRs (one gate at a time): `ADS_OWNER=on`, then
   `BUSINESS_OWNER=on` — each after deploy + secrets + verification
   (`wrangler tail`, a real Ads deposit flow in test mode, a real Business
   checkout in test mode).
2. Move the payment sweep (with the `scheduled()` removal in the same change).
3. Move Business Panfilo (model chain + `AI_ASSISTANT` + queues +
   `CASE_SESSION` already bound).
4. Extract the shared helpers once: have `worker/index.ts` import
   `worker/sharedWorkerDeps.ts` instead of keeping its own copies.
5. Widen `scripts/security-gate.mjs` to scan `worker-feed*/`, `worker-ads/`,
   `worker-business/`; add `lint:feed` and `lint:ads-business` to CI.
