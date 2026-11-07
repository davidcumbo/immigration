# HIMMIH Ads — `ads.immitrip.com`

HIMMIH Ads is a separate **product surface** built on the **same infrastructure** as HIMMIH:
the same Cloudflare account and `immitrip.com` zone, the same Pages project (`immi7`), the same
Worker (`immigration`), the same Supabase project, the same users, the same card-payments integration
(HandyPay; the Stripe integration this document first described was replaced, see §6).

This document is the architecture record and the implementation report for **Phases 1 and 2**
(routing, shell, identity, advertiser accounts, RBAC/RLS, data model, campaign manager, creatives,
moderation, ledger, payments) and for the **Ads Manager UI** that replaced the first, social-styled
shell (§1a). Showing ads to people was built later as **delivery v2** (§11): one inventory, a
client-side engine and server-side ingestion, placement by placement, each switched on only after
it was verified in production. What is still open is in
[Deferred](#deferred-phases-37-and-follow-ups).

---

## 1. Architecture

```text
Cloudflare account 17c5b1e0…
└── zone immitrip.com
    ├── immitrip.com, www.immitrip.com ─┐
    └── ads.immitrip.com  ──────────────┤  custom domains on the SAME Pages project (immi7)
                                        ▼
                    Pages: static SPA (one bundle) + functions/api proxy (per-IP flood cap)
                                        │  service binding (never public)
                                        ▼
                    Worker `immigration`  (worker/index.ts)
                      ├─ worker/ads/hosts.ts    host policy (surface from request.url only)
                      ├─ worker/ads/api.ts      Ads API: SSO, session, CSRF, RPC gateway,
                      │                         creative upload, card (HandyPay) deposit branch
                      ├─ worker/ads/session.ts  encrypted __Host- cookie, CSRF, PKCE helpers
                      ├─ worker/ads/media.ts    image validation + metadata stripping
                      ├─ RateLimiter DO         existing class, per-user/per-category keys
                      └─ R2 MEDIA               existing bucket, `ads/<account>/` prefix
                                        │  user's own Ads access token (RLS applies)
                                        ▼
                    Supabase (same project): ad_* tables, SECURITY DEFINER RPCs, pg_cron
```

**Frontend.** Two separate application shells, chosen before any application code runs (§1a).
HIMMIH never downloads Ads Manager, and ads.immitrip.com never evaluates HIMMIH's social shell.

**Backend.** `handleAdsRequest` runs first in the Worker's fetch handler:

| Host | Allowed backend paths |
|---|---|
| `ads.immitrip.com` | `/api/ads/*`, GET `/api/public/*`, GET `/media/*` — everything else 404 |
| `immitrip.com`, `www` | `/api/ads/sso/start` only (all other `/api/ads/*` → 404); HIMMIH routes unchanged |

The host comes only from `request.url` (the hostname Cloudflare routed on). `Host`,
`X-Forwarded-Host` and `Origin` never choose a surface. Ads routes answer only on the exact
allowlisted host, never on a pattern.

## 1a. Frontend: two shells, chosen by host

**Why the social UI appeared on ads.immitrip.com.** Pages serves one `index.html` to every custom
domain of `immi7`. The production deployment predates the Ads code, so the Ads host received and
ran HIMMIH itself. Even in the Phase 1–2 branch, `src/main.tsx` statically imported `App` (the
social shell, the Supabase client and social CSS), so all of it was downloaded and **evaluated**
on the Ads host before the host check chose Ads.

**Now:**

| Piece | Role |
|---|---|
| `src/main.tsx` | Host router. It imports no application module statically: `loadSurface(surfaceForHostname(location.hostname))` dynamically imports **either** `./socialMain` **or** `./ads/main`, never both. |
| `src/surface.ts` | Exact-hostname allowlist (`ads.immitrip.com`, `ads.localhost`); look-alikes stay social. |
| `src/socialMain.tsx` | HIMMIH's bootstrap, unchanged: `App`, `index.css`, Service Worker, metrics and locale. |
| `ads.html` → `src/ads/entry.tsx` | Dedicated Ads document: no social script, stylesheet, font, manifest or Service Worker is referenced. |
| `src/ads/main.tsx` | Mounts `AdsApp` with the Ads error boundary and the shared `theme` preference. |
| `vite/surfacePreload.ts` | Adds static `modulepreload` hints for HIMMIH to `index.html` (download only), so HIMMIH's cold load is as fast as with a static import. On Ads hostnames an external script (CSP forbids inline scripts) adds the Ads hints instead. |

**Serving `ads.html`: the zone rewrite rule.**

> **Status: applied on 2026-09-25** to zone `immitrip.com` (phase `http_request_transform`,
> ref `himmih_ads_serve_ads_entrypoint`, enabled). It takes effect once a Pages deployment that
> contains `ads.html` is live; until then `/ads` falls back to `index.html` (the previous
> behaviour), and the host router keeps the Ads host isolated either way. Real-host smoke tests
> were not possible from the build environment and must be run after the deploy (see *Verify*).

This is one **URL Rewrite Rule** (Transform Rules) on the existing `immitrip.com` zone. It is free
zone configuration: no new zone, Pages project, Worker or plan. The single source of truth is
`scripts/ads-entry-rewrite.mjs`, and `scripts/ads-entry-rewrite.test.mjs` pins its behaviour.

| | |
|---|---|
| Rule name | `HIMMIH Ads — Serve Dedicated Ads Entrypoint` (API `ref`: `himmih_ads_serve_ads_entrypoint`) |
| Zone / phase | `immitrip.com` / `http_request_transform` |
| Action | Rewrite (internal; not a redirect) → path **Static** `/ads`; query **unchanged** (preserved) |
| Why `/ads` | Pages serves `ads.html` at `/ads`. A request for `/ads.html` is answered with a redirect to `/ads`, which would change the address bar. |

Match expression:

```text
(http.host eq "ads.immitrip.com")
and (http.request.method in {"GET" "HEAD"})
and (http.request.uri.path.extension eq "")
and (not (http.request.uri.path in {"/api" "/media" "/private" "/shorts-media" "/story-media"}))
and (not starts_with(http.request.uri.path, "/api/"))
and (not starts_with(http.request.uri.path, "/media/"))
and (not starts_with(http.request.uri.path, "/private/"))
and (not starts_with(http.request.uri.path, "/shorts-media/"))
and (not starts_with(http.request.uri.path, "/story-media/"))
and (not starts_with(http.request.uri.path, "/assets/"))
and (not starts_with(http.request.uri.path, "/cdn-cgi/"))
and (not starts_with(http.request.uri.path, "/.well-known/"))
```

Why each clause:

- **Exact host.** `immitrip.com`, `www`, `foo.ads.immitrip.com` and look-alikes never match.
- **GET/HEAD only.** Writes (API POSTs) are never touched.
- **No file extension.** Every built file has one: `/assets/*.js|css|map`, `/boot-recovery.js`,
  `/favicon.png`, `/icons/*`, `/manifest.webmanifest`, `/robots.txt`, `/sw.js`. So assets keep
  their own responses and immutable caching. Every Ads route (`/`, `/campaigns`,
  `/campaigns/<uuid>/edit`, `/admin?section=…`, `/auth/callback`, …) has no extension, so the rule
  covers dynamic routes without a list.
- **Excluded prefixes.** They are every Functions/Worker path in `public/_routes.json` (the Ads
  API, SSO exchange, session, CSRF-protected RPC, uploads, billing/card payments, media), plus
  `/assets/`, `/cdn-cgi/` and `/.well-known/`. An API request can never receive HTML because of
  this rule. The test fails if `_routes.json` gains a path the rule doesn't exclude, or if a
  `public/` file would be shadowed.

**Security.** The rule is routing only. Its responses carry the same `_headers` (`/*`) as
`index.html`: CSP, HSTS, `X-Frame-Options`, COOP/CORP. It does not touch the Worker's host
allowlist, the `__Host-` Ads session cookie, CSRF/Origin checks, CORS, RBAC, RLS or the SSO
handoff: none of those paths match.

**Stale Service Worker.** If HIMMIH was ever served on ads.immitrip.com, its `/sw.js` may still
be registered there. Ads Manager unregisters any worker on its own origin at start-up and deletes
`immitrip-*` caches (`src/ads/staleWorker.ts`). Registrations are per origin, so HIMMIH's PWA on
immitrip.com is unaffected.

**Apply** (from a machine with a zone-scoped token; never commit it):

```bash
export CLOUDFLARE_API_TOKEN=…   # permission: Zone → Transform Rules → Edit, zone immitrip.com only
export CLOUDFLARE_ZONE_ID=…     # immitrip.com → Overview → Zone ID
node scripts/ads-entry-rewrite.mjs            # dry run: prints the rule and the calls
node scripts/ads-entry-rewrite.mjs --apply    # idempotent create/update, other rules untouched
```

Or use the dashboard: **immitrip.com → Rules → Transform Rules → Rewrite URL → Create rule**.

1. Name the rule as above.
2. Choose **Custom filter expression → Edit expression** and paste the expression.
3. Under Path, choose **Rewrite to… → Static** and enter `/ads`.
4. Leave Query as **Preserve**.
5. **Deploy**.

The rule is harmless before `ads.html` is deployed: an unknown `/ads` falls back to `index.html`,
which is today's behaviour. It only takes effect once a build containing `ads.html` is live.

**Verify on the real host:**

- `curl -s https://ads.immitrip.com/campaigns?status=ACTIVE | grep -o '<title>[^<]*'` returns
  `<title>HIMMIH Ads`.
- `curl -sI https://ads.immitrip.com/assets/<ads-*.js>` returns `content-type: text/javascript`
  and `cache-control: …immutable`.
- `curl -s https://ads.immitrip.com/api/ads/session` returns JSON.
- `curl -s https://immitrip.com/campaigns | grep -o '<title>[^<]*'` still returns HIMMIH's title.
- A cold load in DevTools → Network requests no `socialMain-*`, `supabase-*` or `motion-*` asset.
- **Rules → Trace** (where available): `https://ads.immitrip.com/campaigns` matches this rule;
  `…/assets/x.js` and `https://immitrip.com/campaigns` do not.

**Rollback:** run `node scripts/ads-entry-rewrite.mjs --remove`, or disable/delete the rule in
the dashboard. That removes only this rule. DNS, the custom domain, the Pages project, Supabase,
the card-payments provider (HandyPay) and HIMMIH are untouched, and the Ads host falls back to `index.html` plus the host router.

**Measured locally** with the exact rule emulated (Chromium, HTTP/2, 150 ms RTT, cold, median of 7):

| Load | Time | JS | CSS | Social assets |
|---|---|---|---|---|
| Ads host, no rule (`index.html`) | 925 ms | 890 KB | 269 KB | `socialMain`, `supabase`, `motion`, social CSS |
| Ads host, with rule (`ads.html`) | 606 ms | 334 KB | 32 KB | none |
| HIMMIH social, rule off / on | 1196 / 1195 ms | 1945 KB | 252 KB | (itself) |

Sizes are decoded bytes after the network is idle, including lazy page chunks. Real-host numbers
depend on Cloudflare's compression and edge latency.

**Ads Manager shell (`src/ads/AdsManagerShell.tsx`).**

- **Sidebar** (collapsible, remembered per browser):
  - Overview, Campaigns, Ad sets, Ads, Creatives, Audiences, Reports;
  - Business: Billing, Team, Verification;
  - Settings and Help;
  - Ads Administration for staff only.
- **Top bar:**
  - breadcrumb, with a Staff marker on `/admin`;
  - Ads search (Ctrl/Cmd+K: pages, campaigns, creatives, and advertisers for staff);
  - a permission-gated **+ Create** menu, Help and derived notifications;
  - the advertiser-account switcher and the avatar menu (appearance, Open HIMMIH, Sign out).
- **Mobile:** a drawer plus a bottom bar (Overview, Campaigns, Reports, Billing, More). Search
  opens in a dialog below 1024 px.
- **Accessibility:** skip link, `aria-current` navigation, labelled icon buttons, focus-trapped
  dialogs, and `aria-sort` on sortable columns.
- **Styling:** its own Tailwind build (`src/ads/ads.css`) with semantic tokens. Dark and light use
  the same `theme` key and `data-theme` attribute as HIMMIH. Colours: blue accent `#1d9bf0` with
  black text; no yellow or gradients; red only for error and warning messages (`text-ads-danger`,
  see AGENTS.md).

**Routes** (one `<Routes>` in `src/ads/AdsApp.tsx`; `/overview` redirects to `/`):

- `/`, `/campaigns`, `/campaigns/new`, `/campaigns/:id`, `/campaigns/:id/edit`
- `/ad-sets`, `/ads`, `/creatives`, `/audiences`, `/reports`
- `/billing`, `/team`, `/verification`, `/settings`, `/help`
- `/get-started`
- `/admin` (staff; `?section=` overview, reviews, verification, advertisers, billing, policy, system)
- `/auth/callback`

**Read RPCs added for the UI** (`20260925120000_himmih_ads_manager_reads.sql`): `ads_list_ad_sets`,
`ads_list_ads` and `ads_report`.

- They are read-only, `SECURITY DEFINER` and gated by `ads_require(account, 'campaigns.read' |
  'reports.read')`.
- They are allowlisted as `read` in the Worker gateway and granted only to `authenticated`.
- Nothing in the ledger, auth or security model changed.

**Honesty rules in the UI.**

- While no delivery flag is on, every performance surface shows "Ad delivery has not launched yet".
- Delivery placements are disabled in the builder ("Coming in a future delivery phase").
- Delivery flags are locked in Admin → System configuration.
- Turning `ads.enabled` on asks for confirmation.
- Figures come only from the ledger and the daily rollups; the UI never invents numbers.

**Measured** (Chromium, HTTP/2, 150 ms RTT, cold cache, median of 7 loads):

| Load | Before | After |
|---|---|---|
| HIMMIH social (immitrip.com) | 1179 ms | 1177 ms (no regression) |
| ads.immitrip.com (production today: full social app) | 1170 ms, ~1.9 MB JS | — |
| ads.immitrip.com via `index.html` (Phase 1–2 branch → now) | 1139 ms, 845 KB JS, social **executed** | 903 ms, social downloaded but **not executed** |
| ads.immitrip.com via `ads.html` (with the rewrite rule) | — | **557 ms, 288 KB JS (~108 KB gzip), 22 KB CSS, zero social code** |

The chart library (recharts, ~100 KB gzip) loads only when a chart has data. Builder, admin,
billing, reports, team and the other pages are their own chunks.

## 2. Domain and DNS (one-time setup, no new zone or plan)

1. Cloudflare dashboard → **Workers & Pages → immi7 → Custom domains → Set up a custom domain** →
   `ads.immitrip.com`. Because `immitrip.com` is a zone in the same account, Cloudflare creates the
   proxied `CNAME ads → immi7.pages.dev` record itself and issues the certificate. No delegated
   zone, no `himmihads.com`, no extra plan.
2. Nothing in `wrangler*.jsonc` changes: the Worker is reached only through the Pages service
   binding, as today.

**Subdomain-takeover hygiene.** The only record created points at our own Pages project. If Ads
is ever retired, remove the custom domain from `immi7` first (that removes the DNS record), and
never delete the Pages project while any custom domain still points at it. There are no CNAMEs to
third-party providers.

## 3. Identity and sessions

One identity: `auth.users`. There are no `ads_users`, no second auth provider, no duplicated
profiles. An advertiser is an `ad_accounts` row that users are **members** of.

**No shared cookie.** The HIMMIH session stays in HIMMIH's origin. Nothing is widened to
`Domain=.immitrip.com`. Ads gets its **own, separate Supabase session** through a one-time
PKCE handoff:

```text
ads tab   verifier, state (sessionStorage) ──► immitrip.com/ads-sso?challenge=S256(verifier)&state
HIMMIH    user clicks "Continue" ──► POST /api/ads/sso/start (Bearer HIMMIH token, HIMMIH origin)
          Worker: ads_sso_issue(sha256(code), challenge)   60 s, single use, MFA-aware
          ──► https://ads.immitrip.com/auth/callback#handoff=<code>&state=…   (fragment: no server, no Referer)
ads tab   state must match; POST /api/ads/sso/exchange {code, verifier} (Ads origin only)
          Worker: ads_sso_redeem (burns the code even on a wrong verifier)
                  → admin generate_link + verify → NEW Supabase session (own auth.sessions row)
                  → Set-Cookie: __Host-himmih_ads=<AES-256-GCM(session)>;
                               Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200
```

- The Ads session's tokens never reach JavaScript. The browser holds only a per-session CSRF token.
- Refresh happens in the Worker. Revocation and bans are re-checked with the same cached
  `/auth/v1/user` check every HIMMIH route uses. Absolute lifetime is 12 h.
- Sign-out revokes only the Ads session (`/logout?scope=local`).
- If the account has verified MFA factors, the handoff requires an `aal2` HIMMIH session.
  Banned, deactivated and unconfirmed-email accounts cannot redeem.
- Login CSRF and session fixation are prevented because a planted link is useless without the
  verifier and state that exist only in the tab that started sign-in.

**CSRF on every Ads write.** Three checks, all required:

1. The cookie is `SameSite=Strict`.
2. The `Origin` header must equal exactly `https://ads.immitrip.com`, and `Sec-Fetch-Site` must be
   `same-origin` when present.
3. `X-CSRF-Token` must be the HMAC of the session id, readable only same-origin.

JSON routes also require `Content-Type: application/json`.

**CORS.** None. No `Access-Control-*` header is emitted anywhere, and the security gate fails the
build if one appears in `worker/`, `functions/` or `server.ts`.

## 4. Access levels

| Who | Access | Enforced by |
|---|---|---|
| Normal user (no active HIMMIH page) | No Ads Manager | `ads_access()`, `ads_create_account` |
| Professional (owns an active page) | `basic` account: REACH/TRAFFIC/PROFILE_VISITS/POST_ENGAGEMENT, 3 running campaigns, no team | `ads_objective_allowed`, submit caps, `ads_invite_member` |
| Business advertiser (business-verified) | `business`: all objectives, team, 50 running campaigns | tier set by verification approval |
| Enterprise | `enterprise`: 500 running campaigns; contract fields ready | ads admin only |
| HIMMIH staff | Ads administration | `user_roles.ads_role` (`reviewer`/`admin`) or `is_admin()` |

`ads.enabled` is **off** by default. While it is off, only staff can use Ads Manager.

Grant staff access (SQL editor):

```sql
insert into public.user_roles (user_id, ads_role) values ('<uuid>', 'admin')
on conflict (user_id) do update set ads_role = excluded.ads_role;
```

## 5. Database (migrations `20260924120000`, `…120100`, `…120200`, `20260925120000`)

| Table | Purpose |
|---|---|
| `ad_accounts` | advertiser (type, tier, verification level, HIMMIH page, currency, enterprise contract fields) |
| `ad_account_members` | user ↔ account with role `OWNER/ADMIN/CAMPAIGN_MANAGER/CREATIVE_MANAGER/ANALYST/BILLING_MANAGER` |
| `ad_account_invitations` | invitations to resolved user ids (no email enumeration) |
| `ad_advertiser_verifications` | verification requests and decisions |
| `ad_campaigns` → `ad_sets` → `ad_units` → `ad_creatives` → `ad_media_assets` | hierarchy (children forced into the parent's account by trigger) |
| `ad_placements`, `ad_context_categories` | configurable placements and the **only** targeting vocabulary |
| `ad_moderation_cases` | campaign reviews and billing cases (staff-only) |
| `ad_ledger_accounts`, `ad_campaign_budgets`, `ad_ledger_entries` | prepaid ledger (append-only entries + locked projections) |
| `ad_payments` | card deposits (HandyPay) and reversals |
| `ad_manual_deposits` | bank-transfer deposit requests, confirmed by staff (dark: `billing.manual_deposits_enabled` is `false`) |
| `ad_daily_metrics` | rollups dashboards read (written by Phase 3) |
| `ad_audit_logs` | append-only audit trail |
| `ad_blocked_domains` | destination denylist |
| `ads_settings` | feature flags and delivery/billing configuration |
| `ads_sso_grants` | hashed one-time handoff codes |
| `user_roles.ads_role` | new nullable column for staff |

Targeting lives in `ad_sets.targeting` as allowlisted JSON rather than an `ad_targeting_rules`
table. Unknown keys are rejected, so sensitive targeting cannot be stored at all.

**The legacy admin ad system is removed from the code (2026-10-17, the owner: "se já existe o
HIMMIH Ads, não vejo o sentido de manter anúncios de admin").** That system was the
`advertisements`, `cover_ads` and `ad_plans` tables and the `review_advertisement` RPC, created
from the admin dashboard's "Capa & Chat" tab and the professional hub's "Patrocinar a minha
página" form. Their production rows were already deleted; nothing in the browser or the Worker
reads or writes them any more (pinned by `src/lib/legacyAdsRemoved.test.ts`), and
`/publicidade/:id` resolves HIMMIH Ads units only. The tables and their functions, policies and
triggers are dropped by a later migration, applied only AFTER the release that stopped using them
is live — `src/lib/database.types.ts` keeps their generated types until then.

### RLS and grants

- No client role has INSERT/UPDATE/DELETE on any Ads table. Every write is a SECURITY DEFINER
  RPC that derives the actor from `auth.uid()` and calls `ads_require(account, capability)`.
- SELECT policies are membership-scoped through `ads_can(account, capability)`, which is
  SECURITY DEFINER and STABLE so policies don't recurse:
  - campaigns and creatives: any member;
  - ledger and payments: `billing.read`;
  - audit: `audit.read`;
  - moderation cases: staff only;
  - settings and SSO grants: no client access.
- A non-member always gets "not found", never "forbidden", for any id (IDOR/BOLA).
- The existing database event trigger adds the central text/URL validator to every new text
  column automatically.

## 6. Money

- Integer cents (`bigint`) everywhere. The only division is in the UI at display time; typed
  amounts are parsed string → cents.
- `ad_ledger_entries` is append-only (trigger). Corrections are compensating entries. Types:
  `DEPOSIT, RESERVE, SPEND, RELEASE, REFUND, CREDIT, ADJUSTMENT`. Each entry records
  `transaction_id, account, campaign, amount, currency, deltas, balances after, event_id,
  idempotency_key (UNIQUE), actor, created_at`.
- Only `ads_ledger_post()` moves money. It is not callable by clients, takes row locks in a fixed
  order (ledger account, then campaign budget), and is idempotent on the key.
  `ads_ledger_reconcile()` proves the projections equal the sum of the entries.
- **Prepaid**: submitting reserves the whole planned total. If the balance is short, the campaign
  goes to `PENDING_PAYMENT` and nothing is reserved. Spend can only consume a reservation and is
  clamped to it, so a campaign cannot overspend.
- **Payment never approves**: the only exit from `PENDING_REVIEW` is a staff decision. Rejecting,
  withdrawing, ending or completing a campaign releases the unspent reserve.
- **Card, through HandyPay** (replaced the Stripe integration of Phase 2; design in
  `docs/runbooks/handypay.md`): hosted checkout with the amount taken from the
  `ads_begin_deposit` row, never from the client. HandyPay has no idempotency key, so the
  attempt is one `payment_checkouts` row per deposit and the provider metadata carries our
  checkout id, which is what refunds and disputes are matched back with.
  - The one webhook route, `/api/credits/webhook` on the main host (the Ads host still answers
    404 there), verifies the `X-HandyPay-Signature` HMAC and claims the event id before any
    effect. Completion checks that session, amount and currency all match. Duplicates are no-ops.
    A reversal is computed by the payments module as a cumulative total and posted once.
  - A reversal may push the balance negative; that pauses running campaigns and opens a
    billing case for staff. A dispute holds the account (`SUSPENDED`, campaigns paused) until
    staff lift it with `ads_admin_set_account_level`.
  - The card path ships **closed**: `ad_deposit` is not in the card purposes and every Ads
    account is EUR, which the card currency allowlist (USD) refuses. It opens only after HandyPay
    accepts a prepaid advertising balance in writing and USD Ads accounts exist.
  - HIMMIH never sees card data.
- **Bank transfer** (new, dark): the advertiser requests a deposit (`ads_request_manual_deposit`),
  pays by transfer writing the `HA-` reference (the code, the requester's complete name and the moment and place of the request, e.g. `HA-7F3K2Q-ANA-LOPES-20261106153045S088383E0132344`: 20261106170000, 20261106170400), and an ads admin confirms the amount that was
  really received (`ads_admin_confirm_manual_deposit`), which posts the ledger `DEPOSIT`. Off
  until the owner sets `billing.manual_deposits_enabled`.
- Staff credits, adjustments and refunds need an ads admin, a reason and an idempotency key, and
  are audited.

## 7. Moderation and policy

```text
DRAFT → PENDING_PAYMENT → PENDING_REVIEW → APPROVED → ACTIVE ↔ PAUSED → COMPLETED
                                         ↘ REJECTED (reserve released)   ↘ LIMITED
account suspension: live/in-review → SUSPENDED (restorable to where each campaign was)
```

- `ads_policy_screen` (EN/PT/ES/FR) **blocks** fake documents, illegal border crossing,
  trafficking/smuggling, government impersonation and phishing wording.
- It flags guarantee claims ("100% visa guaranteed"), "no documents needed", employment and
  financial claims for **senior review**, which only an ads admin can approve.
- High-risk advertisers (immigration, education, insurance, financial, accommodation) and
  high-risk contexts need `BUSINESS_VERIFIED` before approval.
- Creatives are templates: image, headline (60), text (300), an enumerated CTA and one https
  destination. There is no field that can hold HTML, script, iframes or tracking tags.
- Every piece of advertiser text renders as escaped React text. No new HTML sink was added.
- **Destinations**: https only, no credentials, default port only, a public DNS name. Every IP
  literal (v4/v6/decimal/hex), localhost, `.local`/`.internal`, metadata hosts and blocked
  domains are refused.
  - The same vectors are enforced in SQL (the authority) and in `src/lib/adsDestination.ts`.
  - Nothing fetches advertiser URLs server-side in V1. Any future inspection must go through
    this allowlist, with timeouts, a redirect cap and a body cap.
- **Uploads**:
  - Only static JPEG, PNG and WebP, identified by magic bytes, never the extension or declared
    type. SVG, GIF, animated PNG/WebP and HEIC are refused.
  - Limits: 5 MB, 200–8000 px, 40 MP, aspect ratio 9:16 to 1.91:1.
  - EXIF/GPS, XMP, comments, text chunks and trailing polyglot bytes are stripped by rewriting
    the container; pixels are not re-encoded.
  - Files are stored under `ads/<account>/`. Media is registered by the Worker only, and the
    stored object is deleted again if registration is refused.

## 8. Tests

| Suite | What it proves | How to run |
|---|---|---|
| `supabase/tests/ads_authorization.sql` | IDOR/BOLA across every table and RPC, direct-write denial, role escalation, last-owner protection, SQL-injection shapes, stored markup stays inert text, control/bidi chars, SSRF/phishing URLs, policy blocking/senior review, targeting allowlist, prepaid/pending-payment, payment ≠ approval, webhook replay and mismatch, cumulative reversals, spend clamp/replay, lifecycle release, suspension/restore, SSO single-use/verifier-burn/expiry/MFA/ban/unconfirmed, append-only, reconciliation | `supabase/tests/run_ads_db_tests.sh` |
| `supabase/tests/ads_ledger_concurrency.mjs` | 100 parallel spends on one reserve (no overspend), 100× same batch, 100 duplicate webhooks, 50 parallel deposits/credits, 100× same staff key, 20 campaigns racing for a balance that fits 5, 70 concurrent out-of-order refunds, reconciliation | same runner |
| `worker/ads/ads.test.ts` | host isolation (incl. X-Forwarded-Host), cookie flags/tamper/cookie tossing, CSRF/origin/Sec-Fetch-Site, RPC allowlist, argument injection, error redaction, rate limit, token refresh/revocation, SSO start/exchange, uploads (polyglot, HTML-as-PNG, cleanup), metadata stripping, card-payment event routing | `npx vitest run worker/ads` |
| `src/lib/adsDestination.test.ts` | destination vectors mirrored from SQL | `npx vitest run src/lib/adsDestination.test.ts` |
| `src/ads/shellIsolation.test.ts` | Module graph: nothing reachable from `ads.html`/`src/ads/main.tsx` is a social module, social CSS, the Supabase client or React Query, and HIMMIH never reaches `src/ads`. Runtime: direct loads of `/`, `/campaigns`, `/billing` and `/reports` render the Ads shell and never import `App`, Navigation (Navbar/Sidebar/BottomNav), Feed, Stories or the Supabase client. DOM: no social search, stories, feed, news, jobs or accommodation links. The chart stays out of the first chunk. | `npx vitest run src/ads/shellIsolation.test.ts` |
| `src/hostRouting.social.test.ts`, `src/hostRouting.ads.test.ts` | `immitrip.com` loads only the social bootstrap; `ads.immitrip.com` loads only Ads Manager | `npx vitest run src/hostRouting` |
| `src/surface.test.ts`, `src/ads/permissions.test.ts` | exact-host selection (look-alikes stay social); the UI permission mirror equals the SQL `ads_role_allows` matrix | `npx vitest run src/surface.test.ts src/ads/permissions.test.ts` |

CI runs the database suites in the new `ads-database` job against a disposable Postgres 16. The
runner builds the database from the real migrations and needs no production credentials. The
security gate adds Ads invariants: host-only HttpOnly cookie, CSRF/origin checks, both
allowlists, no CORS, and no Supabase client in `src/ads`.

**Not performed (nothing to measure yet):** ad-decision latency, event-ingestion throughput,
queue lag and Feed/Shorts "Ads on vs off" load tests. No delivery path exists in Phases 1–2, and
HIMMIH surfaces make zero Ads calls. These are Phase 3 exit criteria.

## 9. Cost

- **No new**: plan, account, zone, Supabase project, auth provider, database, R2 bucket, Queue,
  Worker, Durable Object class, KV namespace or payment-provider account (HandyPay is the one the
  platform already uses for every card payment).
- **One new DNS record**, created by the Pages custom domain (free).
- **Variable usage**, all low volume because Ads Manager is a staff/advertiser tool:
  - Worker requests;
  - one RateLimiter DO request per Ads API call, keyed per user and category;
  - Supabase RPC calls;
  - R2 writes and storage for creative images (bounded to 60 uploads/h and 200 MB/day per user);
  - one pg_cron tick every 5 minutes (a handful of indexed updates);
  - card processing fees on deposits (HandyPay: 4.9% + US$0.40 per sale).

## 10. Rollout and rollback

1. **Prerequisites (secrets, not infrastructure)**: `SUPABASE_SERVICE_ROLE_KEY` set on the
   `immigration` Worker. Without the service key, sign-in answers 503 and nothing else is
   affected. Card deposits additionally need `HIMMIH_PAY` and `HIMMIH_PAY_WEBHOOK_SECRET`
   (the HandyPay key and the webhook signing secret) and stay closed until the go-live steps of
   `docs/runbooks/handypay.md`; there is no Stripe secret any more.
   - The webhook endpoint and its events (`REQUIRED_WEBHOOK_EVENTS`) are registered with
     `scripts/handypay-register-endpoint.mjs`, not in a Stripe dashboard.
   - Supabase Auth's email provider must allow magic-link verification (it is used server-side
     only; no email is sent).
2. Apply the four migrations. They are additive: new objects plus one nullable column. All flags
   start off.
3. `npm run cf:deploy`, then `npm run pages:deploy`. HIMMIH behaviour is unchanged apart from the
   new `/ads-sso` confirmation page.
4. Add the `ads.immitrip.com` custom domain (§2) and the `ads.html` rewrite rule (§1a,
   `node scripts/ads-entry-rewrite.mjs --apply`). Grant staff `ads_role`, then test end to end with the bank-transfer path (a HandyPay `hp_test_` key is usable only by a platform admin).
5. Open gradually: set `ads.enabled` on in Ads administration → Settings when ready.
   Delivery flags stay off until Phase 3.

**Rollback**:

- Turn `ads.enabled` off, which instantly closes Ads Manager to non-staff.
- Roll the Worker back with `wrangler rollback` and Pages from its dashboard. Removing the
  custom domain takes `ads.immitrip.com` offline.
- The schema can stay (it is inert). If it must go, drop the `ads_*` functions and the `ad_*` /
  `ads_*` tables and remove `user_roles.ads_role`. Never delete ledger rows on a live system;
  they are the financial record.

**Schema assumptions to confirm against production before applying** (taken from this repo's
migrations and generated types, not from the live database):

- `user_roles(user_id PK, role default …)`;
- `profiles(full_name, status ∈ active/deactivated/banned, is_banned)`;
- `business_profiles(owner_id, status 'active', name)`;
- `auth.mfa_factors(status 'verified')`;
- `auth.users.email_confirmed_at`;
- `fin_block_mutation()` and `is_admin()` present;
- `pg_cron` installed, which is optional (the tick is only scheduled when it exists);
- no pre-existing objects named `ad_accounts`, `ad_campaigns`, `ad_sets`, `ad_units`,
  `ad_creatives`, `ad_ledger_*`, `ad_payments` or `ads_*`.

## 11. Delivery v2 — showing ads (migrations `20261003*` onwards)

**One inventory.** `public_ad_inventory()` (service role only, edge- and Redis-cached at
`/api/public/ad-inventory`) lists every ad that may run now, each with the placements it is
eligible for (the ad set's, or every bookable one in AUTO mode) ∩ placements switched on ∩ its
format. It carries no reader. Staff get the unswitched placements too with `?adsPreview=1`
(`/api/social/ad-inventory-preview`, never billed).

**The engine runs in the browser** (`src/lib/ads/`, pure and tested): targeting (`targeting.ts`,
AND across dimensions, OR within one; minors get contextual ads only), the per-session slots and
caps (`delivery.ts`), the auction (`auction.ts`: bid × relevance × pacing × quality), and one
planner per surface (`feedPlan`, `storiesPlan`, `listPlan` for Explore and Shorts, `searchPlan`,
`panfiloPlan`). Measurement is `exposure.ts`: IMPRESSION when an ad reaches the screen, VIEWABLE
after 1 s at ≥ 50 % (2 s for a sponsored Short, a playing video), CLICK when its HIMMIH page opens,
LINK_CLICK when the reader leaves for the advertiser (what CPC pays), VIDEO_COMPLETE.

**The server decides what counts.** `ads_ingest_events_v2` (service role, called by the Worker
with Cloudflare's country) re-checks every event — placement switched on, format, targeting it
can know, grace period, caps per ad set, budgets — records rejected events with their reason and
never bills them. `ads_rollup_delivery` bills per campaign and placement, never above today's
daily budget or the reservation.

**Placements** (switch = `ad_placements.bookable` + the `ads.<placement>` setting):

| Placement | Where | Formats |
|---|---|---|
| FEED | a card between Home posts | image, video |
| STORIES | a slide between people's stories | image, video |
| EXPLORE | a tile in Search's Explore grid | image, video (poster) |
| SEARCH | one compact result, only when the ad answers the search | image |
| PANFILO_SPONSORED | a partner card after a Panfilo answer that is a moment for it | image |
| SHORTS | a full-screen video among the Shorts | video |

**Video creatives.** The Manager prepares a video on the device with the Shorts pipeline
(`prepareVideoForDelivery`: H.264/AAC, ≤ 720p, ≤ 30 fps, within `creative.video_max_bytes`),
captures its poster (`src/lib/videoFile.ts`, shared with Shorts and stories) and uploads the
poster through the image route, then the MP4 as the raw request body to
`/api/ads/creatives/upload-video`. The Worker stores it only if `probeMp4` + `checkDeliveryProfile`
accept it (the Shorts profile) and it is ≤ `creative.video_max_seconds` and 9:16–16:9, with the
uploader's `udta`/`meta` boxes renamed to `free`; `ads_register_video_asset` re-checks the account,
the ceilings and the poster. Outside Shorts a video never plays on its own (the platform's rule):
it shows its poster and plays on a tap, through the video stories' player (`StoryVideo`). In
Shorts it plays like every Short, through `ShortPlayer` with a public `clip` — which records no
Shorts engagement, so a paid clip never feeds the ranking.

**Panfilo's sponsored partner** (`panfiloMoments.ts`, `panfiloPlan.ts`, `panfiloSafety.ts`). A
card follows a *moment*, never a count: the reader's question or the answer is about something a
partner does, Panfilo set out the routes, added documents or delivered the final plan. Never in
the first three answers, under an answer that asks the reader for something, right after
personal data, in a conversation about a sensitive situation or soon after distress, for a person
whose journey is itself sensitive, in an interview simulation or with the asylum interlocutor.
The partner must serve the reader's destination (its ad set names it), and its ad must be about
the moment's topic — its own words say so, or its ad set names at most two contexts; a high-risk
topic needs a verified advertiser. At most one card every six answers, two a day across both
chats, never the same partner twice in a conversation. "Not relevant" in the card's menu hides it,
mutes its topic in Panfilo for 30 days and records a NOT_RELEVANT event (never billed). The card
is never inside the answer or in the AI's context, and nothing of the conversation leaves the
browser beyond the matched context code.

## Deferred (Phases 3–7) and follow-ups

Delivery itself is built (§11). What follows is what was designed early and is still open; nothing
below is half-built.

- **Phase 3 — delivery.**
  - Approved-campaign snapshots, cached at the edge.
  - A hot path of edge eligibility → candidate cache → budget check → decision, with no
    relational joins per slot.
  - Budget coordination through a **sharded** Durable Object per campaign (never one global
    object).
  - Short-lived signed delivery tokens binding `delivery_id/campaign/creative/placement/ts/exp`.
  - Event pipeline on a dedicated Queue (`ads-events`, justified by volume and isolation) with
    `AD_REQUESTED … CLICKED` events and billable-event rules.
  - Batched `ads_record_spend` (already implemented and tested), hourly and daily rollups, and
    replay protection by event id.
  - Load and concurrency benchmarks with Ads off vs on.
- **Phase 4**: Promote Post (flag `ads.promote_post`), fraud scoring, and PDF export (CSV already
  exists).
- ~~Phase 5 (Shorts, Stories, video creatives), Phase 6 (Explore, Search), Phase 7 (Panfilo),
  minors~~ — built in delivery v2 (§11).
- **Context taxonomy**: "translation/apostille" and "bank account" are partner topics with no
  category of their own yet (today they fall under IMMIGRATION_SERVICES and, in Panfilo only,
  MONEY_TRANSFER). Proposed: DOCUMENT_SERVICES and BANKING, with phrases and i18n in both systems.
- **Ads Manager**: explain Panfilo's conditions to the advertiser at the placement (target the
  destination; copy about the topic or ≤ 2 contexts; a verified account for high-risk topics).
- **Also deferred**:
  - verification document upload (private R2);
  - a per-account pilot allowlist (V1 has a global flag plus staff-only access).
  - (Done since: the Ads Manager in PT/ES/FR — `src/ads/i18n`; viewer reports — `ad_unit_reports`
    and the report queue in Ads administration.)
