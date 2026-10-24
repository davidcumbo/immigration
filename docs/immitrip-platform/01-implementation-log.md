# Immitrip platform — implementation log (2026-10-22)

Companion to `00-discovery.md`. What this change builds, what is real, what is scaffolded, and what
is deliberately left inert until a product or billing decision is taken. Nothing here is deployed;
no production migration was run; no production data was changed.

## What is real (works end to end once the migrations are applied)

### Panfilo.AI typed tools (Stage B)
- `worker/ai/tools/` — registry of 21 tools (17 reads, 4 writes), closed-object input validation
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
- Where members find it (2026-10-24): `/relocation` was linked only from the Dashboard and the process
  page, so a member working in **Minha Jornada** never saw it. That page now has a "Relocação" tab
  right after "Início" (`src/lib/journeyTabs.ts` is the one list of the tabs; `?tab=relocation` opens it
  directly). The page's name was then changed by the owner (2026-10-24) from "Minha Jornada" to
  **"Painel de Viagem"** (`myJourney` in the four locales; the route stays `/my-journey`, the
  profile's "Jornada" tab and the interactive journeys keep their names).
  The tab and `/relocation` draw the same `RelocationDashboardView`, so they cannot differ;
  the view loads only when the tab opens, and the dashboard is requested then, not with the page.
  It needs the 22 Oct backend (migrations, Worker) like `/relocation` does: without it the tab shows
  "Não foi possível carregar o painel" with a retry button.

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
- `search_groups` (owner's ask, 2026-10-22) suggests the member's exact community group first
  ("Angolanos em Portugal" for an Angolan going to Portugal), then the destination's groups and the
  nationality's worldwide group, from the cached `community_groups` list with its ISO links
  (`origin_country_code`, `host_country_code`; an unlinked row falls back to the name rule in
  `src/lib/communityGeo.ts`). Reasons are codes (`worker/groups/matching.ts`); each match links to
  `/chat-group/:id` and says whether the member is already in it (read as the member). The
  dashboard's "Grupos para mim" quick action runs the same tool; the dashboard prompt
  (`dashboard@2`) tells the model to use it and never to name a group it did not return.
- `search_specialists` (owner's ask, 2026-10-22) suggests the exact specialist first: "advogado
  de emigração" asks for two kinds of help (lawyer, visa) and a specialist listed for both is the
  exact answer, one listed for one of them is "of the right area", anyone else is left out. Kinds
  come from the directory's category keys, the name and the listed services' titles
  (`worker/specialists/matching.ts`, the stems table shared with the discovery chat); then the
  member's destination and city (from the listed address) and the platform's verification. Each
  match links to `/specialists/:id`. The dashboard's "Especialistas para mim" quick action runs it
  with no kind (destination's verified specialists first).
- `search_products`, `search_education`, `search_mentors` (owner's ask, 2026-10-22, in that order):
  HIMMIH BUY products on sale (read through `market_browse` pages into the platform cache, the
  caller's `is_mine` dropped; ranked by what was asked, the destination, digital or shipped,
  price ceiling, verified seller; links to `/market/:id`); the Education directory the app ships
  (`src/data/*`, indexed once in the Worker on first use; ranked by category, words, destination,
  city, free first; facts only from the directory, the official site when it is a safe web
  address; links to `/education`); and mentors (specialists with a HIMMIH video session, i.e.
  `services.video_mode` optional/only, or mentoring listed; the services list now carries
  `video_mode`, `session_minutes`, `price`, `currency`). `get_booking_status` also lists the
  member's upcoming video sessions (`mentoring_upcoming`, pilot filter applied as on the route)
  and whether video bookings are open. Pure rankers with tests: `worker/products/matching.ts`,
  `worker/education/directory.ts`, `worker/specialists/mentoring.ts`.
- `search_travel_options` answers `pending: true` with an honest message: **no travel provider is
  contracted**. `worker/travel/providers.ts` defines the interface and reads credentials from env
  names only; `configuredTravelProviders()` returns `[]` until one exists.

### Jobs stay HIMMIH Talent only (owner's decision, 2026-10-22)
Google has no authorized API for reading its job listings (Google for Jobs is an index of other
sites; scraping it or paying a scraper breaks its terms). A fallback to external job boards was
built and then **removed on the owner's instruction, to keep scams off the platform**: every job a
member or Panfilo.ai sees is a HIMMIH Talent opening posted by an organization on the platform,
and no route, tool or page reads an outside board. Do not reintroduce one.
- **Structured data for Google** (`src/lib/jobPostingSchema.ts`, `useJsonLd`): the public job page
  carries a schema.org `JobPosting` built from the stored job (title, description, datePosted,
  hiringOrganization, country, telecommute for remote, validThrough, employmentType, baseSalary only
  when the job states them; `directApply`), serialized so no description can close the script block.
  This is what makes HIMMIH Talent jobs eligible for Google for Jobs. Tests:
  `src/lib/jobPostingSchema.test.ts`.

### Relocação (HIMMIH Business product; named "Immitrip for Business" until the owner renamed it, 2026-10-22) — relocation cases (Stage G)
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
| External job sources | Removed by decision | Only HIMMIH Talent is searched (owner, 2026-10-22: no outside jobs, to avoid scams). HIMMIH jobs are offered to Google for Jobs through `JobPosting` structured data; whether Google indexes them is Google's call, not confirmed here. |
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
- No external job board credential exists or is read: jobs are HIMMIH Talent only.
- Business flag to open the product: `business.relocation.enabled` in `business_settings` (staff,
  from the Business admin page).

## Gates run on this change
- `npm run lint`, `npx tsc --noEmit -p worker/tsconfig.json`: pass.
- `npm run security:check`: pass (route audit: 80 HIMMIH, 28 Business routes; direct-DB ratchet 690/690
  after the merge with `main`).
- Disposable DB suites: Business (9 suites incl. relocation) and relocation (foundation + Stripe): pass.
- Unit suites: `vitest run` passes (JobPosting included); the production build passes.

## Deployment
Not deployed. Production deployment and migrations require explicit approval and are run from
the owner's machine with the deploy prompt; this session never holds a Cloudflare token.
