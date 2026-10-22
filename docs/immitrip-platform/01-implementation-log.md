# Immitrip platform — implementation log (2026-10-22)

Companion to `00-discovery.md`. What this change builds, what is real, what is scaffolded, and what
is deliberately left inert until a product or billing decision is taken. Nothing here is deployed;
no production migration was run; no production data was changed.

## What is real (works end to end once the migrations are applied)

### Panfilo.AI typed tools (Stage B)
- `worker/ai/tools/` — registry of 16 tools (12 reads, 4 writes), closed-object input validation
  (`schema.ts`), HMAC confirmation tokens for consequential writes (`confirm.ts`, 10-minute TTL,
  bound to user + tool + canonical args), executor with entitlement and rate checks (`executor.ts`).
- `POST /api/ai/tools/run` (reads: 120/min, writes: 60/h) and `GET /api/ai/tools`.
- The dashboard assistant (`worker/ai/toolTurn.ts`, assistant id `dashboard`): tool rounds run
  inside the metered call, reads execute as the member (RLS), writes become **proposals** the member
  confirms on a card; the model never writes on its own say-so.

### Intelligent Immigration Dashboard (Stage D) — `/relocation`
- One read, `GET /api/relocation/dashboard` → `relocation_dashboard_v1()` as the member: plan,
  action plan with counted progress, document centre, budget planned/spent, milestones,
  notifications, latest assessment, audit trail, employer invitations.
- Every change goes through a tool call; the member's own click is the confirmation.
- No direct database call in any new page (`src/pages/relocationPages.test.ts` enforces it, and
  the direct-DB ratchet does not grow: 690 after the merge with `main`).

### AI Immigration Assessment (Stage C) — `/assessment`
- `POST /api/ai/assessment` (`worker/ai/assessment.ts`): metered on `glm_chat`, per-tier monthly
  quota (`immitrip_entitlements`), structured JSON output validated twice (TS `parseAssessment`
  and SQL `immigration_assessment_record`), HMAC-signed before storage.
- Provenance: a pathway may cite only ids from `official_sources`; **a cost or a timeline without a
  cited source is dropped**, in TS and again in SQL. 47 real government portals are seeded with
  `verified_at = null` — they are addresses, not verified facts, until staff verify them.
- The page shows the disclaimer in four languages and never shows a figure the model invented.

### Jobs and travel (Stages E/F)
- `search_jobs` ranks only HIMMIH Talent openings (`worker/jobs/matching.ts`) with reason and
  blocker codes (visa sponsorship, nationality, experience, language, remote, verified
  organization); the page translates codes, never free text from the model.
- `search_accommodation` reads the platform's own listings.
- `search_travel_options` answers `pending: true` with an honest message: **no travel provider is
  contracted**. `worker/travel/providers.ts` defines the interface and reads credentials from env
  names only; `configuredTravelProviders()` returns `[]` until one exists.

### External job boards and Google for Jobs (jobs "posted on Google")
Google has no authorized API for reading its job listings (Google for Jobs is an index of other
sites; scraping it or paying a scraper breaks its terms), so "jobs posted on Google" is served
the two legitimate ways:
- **Fallback to authorized boards** (`worker/jobs/external.ts`): when HIMMIH Talent has no match
  (or the model asks `include_external: true`), `search_jobs`, the dashboard quick action and the
  `/jobs` page empty state ask the boards with an API or a public feed: Adzuna and Jooble (need
  keys, inert until the secrets exist), Remotive and Arbeitnow (keyless public feeds, on by default,
  `EXTERNAL_JOBS_PUBLIC_BOARDS=off` disables them). `GET /api/jobs/external` (session, 30/10 min)
  serves the page. Each result is plain text, names its source, keeps the board's attribution and
  opens on the board's own https page (host allowlist per provider, re-checked by `safeExternalHref`);
  salaries and dates come from the board or are omitted. Answers are cached per provider and query
  (`EXTERNAL_JOBS`, 15 min) to protect quotas; a board that fails is reported by name, and with no
  board configured the answer is `pending: true` with a message, never an invented job.
  Tests: `worker/jobs/external.test.ts`.
- **Structured data for Google** (`src/lib/jobPostingSchema.ts`, `useJsonLd`): the public job page
  carries a schema.org `JobPosting` built from the stored job (title, description, datePosted,
  hiringOrganization, country, telecommute for remote, validThrough, employmentType, baseSalary only
  when the job states them; `directApply`), serialized so no description can close the script block.
  This is what makes HIMMIH Talent jobs eligible for Google for Jobs. Tests:
  `src/lib/jobPostingSchema.test.ts`.

### Immitrip for Business — relocation cases (Stage G)
- Migration `20261022110000_himmih_business_relocation.sql`: switch `business.relocation.enabled`
  (OFF), permissions `relocation.read` / `relocation.manage`, tables
  `organization_relocation_cases`, `_tasks`, `_events` (append-only), RLS fail-closed, 11
  organization RPCs behind `business_relocation_require`, 2 member RPCs.
- Consent model: the organization invites a HIMMIH member by username; **nothing is shared until
  the member accepts** on immitrip.com; what is shared is only the journey stage and task counts
  (`business_relocation_employee_progress`), never titles, documents, notes, budget or assessment;
  either side ends it; every change is audited.
- Business UI: `/relocation` and `/relocation/:id` (src/business/relocation), nav, ComingSoon,
  i18n in four languages, server-message catalogue. Member UI: the "Organizations following you"
  card on `/relocation` with Accept / Decline / Stop sharing (`POST /api/relocation/employer-invitation`).
- Tests: `supabase/tests/business_relocation_authorization.sql` (switch, roles, tenant isolation,
  validation, checklist, timeline, consent loop, append-only), run by `run_business_db_tests.sh`
  (CI job `platform-database`).

### Monetization (Stage H) — inert by design
- `immitrip_entitlements()` (server-side tiers free/plus/premium/business from `ai_subscriptions`
  and organization membership) gates assessments per month and tool features.
- Migration `20261022120000_ai_subscription_stripe.sql`: `ai_plans.stripe_price_id` (null),
  Stripe columns on `ai_subscriptions`, `ai_stripe_checkouts`, `ai_billing_events`
  (idempotency by Stripe event id), service-role functions `ai_stripe_activate_subscription`,
  `ai_stripe_renew_subscription`, `ai_stripe_sync_subscription`, `ai_stripe_expire_checkout`.
- Worker: `POST /api/billing/subscribe` creates a Checkout Session (mode=subscription) from the
  plan's price — the browser sends only a plan id; the existing webhook verifies the Stripe
  signature, then `worker/billing/subscriptions.ts` claims the event id and applies exactly one
  effect; redeliveries are no-ops; database failures answer 500 so Stripe retries.
- **While every `stripe_price_id` is null (as this migration leaves production), the card button
  does not render and the route answers `card_unavailable`.** The manual request flow is untouched.
  Setting a price id on a plan is the decision that turns live billing on — it needs explicit
  approval and Stripe products/prices created in the dashboard first.
- Tests: `worker/billing/subscriptions.test.ts` (mapping, idempotency, retry) and
  `supabase/tests/ai_subscription_stripe.sql` (fence, claim, activate once, renew per invoice,
  sync/cancel, entitlements reflect it).

## What is scaffolded or pending (not claimed as done)
| Area | State | What is missing |
|---|---|---|
| Travel marketplace | Interface only | A contracted provider and its credentials (names in `TravelEnv`). The tool answers "pending", never a fabricated option. |
| External job sources | Authorized boards, keyed ones pending | Remotive and Arbeitnow answer with no credential; Adzuna and Jooble stay inert until `ADZUNA_APP_ID`/`ADZUNA_APP_KEY` and `JOOBLE_API_KEY` are set (a product decision: both have usage terms and quotas). Google is never read; HIMMIH jobs are offered to Google for Jobs through `JobPosting` structured data, and whether Google indexes them is Google's call, not confirmed here. |
| Web retrieval for the knowledge layer | Not started | `official_sources` is a curated registry; the model cites ids, it does not browse. |
| Source verification | Seeded, unverified | `verified_at` is null on all 47 rows; `official_sources_admin_upsert` exists for staff. |
| Stripe live billing | Inert | Products/prices in Stripe, price ids on `ai_plans`, webhook events enabled for `invoice.paid`, `customer.subscription.updated/deleted`, `checkout.session.*`. Customer portal (self-service cancel) not built. |
| GLM tool calling | Untested live | `callJourneyModelWithTools` sends OpenAI-style `tools`; if the model ignores them the turn degrades to a direct answer (no tools, no writes). |
| Business relocation E2E in a browser | Not run | DB and unit suites pass; no Playwright run against the Business shell. |

## Migrations in this change (apply in order; all additive)
1. `20261022100000_immitrip_relocation_foundation.sql`
2. `20261022110000_himmih_business_relocation.sql`
3. `20261022120000_ai_subscription_stripe.sql`

Rehearsal before production (never skip): run each inside `BEGIN; … ROLLBACK;` against production
with the Management API, then run the live suites that read `.mcp.json`. Each migration only adds
columns, tables, functions and policies; the one replaced function is `business_role_allows`
(permission map, superset of the current one).

Disposable-database suites (no production credential), already in CI for Business:
```
BUSINESS_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/business_test bash supabase/tests/run_business_db_tests.sh
RELOCATION_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/relocation_test bash supabase/tests/run_relocation_db_tests.sh
```

## Secrets and configuration (names only; never values)
- Worker: `AI_REVIEW_SIGNING_KEY` (already in use; the assessment signs with it), `SIGNING_SECRET`
  (tool confirmation tokens), `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (already configured
  for credits; subscriptions reuse the same webhook endpoint).
- Travel (optional, pending): `TRAVEL_FLIGHTS_API_KEY`, `TRAVEL_FLIGHTS_API_BASE`.
- External job boards (optional): `ADZUNA_APP_ID` + `ADZUNA_APP_KEY` (Adzuna developer account),
  `JOOBLE_API_KEY` (Jooble partner API); `EXTERNAL_JOBS_PUBLIC_BOARDS=off` switches the keyless
  boards (Remotive, Arbeitnow) off. Nothing is read from Google.
- Business flag to open the product: `business.relocation.enabled` in `business_settings` (staff,
  from the Business admin page).

## Gates run on this change
- `npm run lint`, `npx tsc --noEmit -p worker/tsconfig.json`: pass.
- `npm run security:check`: pass (route audit: 80 HIMMIH, 28 Business routes; direct-DB ratchet 690/690
  after the merge with `main`).
- Disposable DB suites: Business (9 suites incl. relocation) and relocation (foundation + Stripe): pass.
- Unit suites: `vitest run` 394 files / 5161 tests pass (external boards and JobPosting included); the
  production build passes.

## Deployment
Not deployed. Production deployment and migrations require explicit approval and are run from
the owner's machine with the deploy prompt; this session never holds a Cloudflare token.
