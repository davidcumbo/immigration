# Immitrip platform — Phase Zero discovery (2026-10-22)

Read from the repository at `df28f2d` (branch `claude/optimistic-faraday-us4nfd`, which contains `main`)
and from the production schema (read-only queries through the Management API). Nothing here was
changed; this is the map the implementation stages build on.

## 1. Stack

| Layer | What runs | Where |
|---|---|---|
| Web app | React 19, Vite 6, TypeScript 5.8, Tailwind 4, TanStack Query 5, react-router 7, PWA (`src/sw.ts`) | `src/` — HIMMIH (social, `immitrip.com`), HIMMIH Business (`src/business`, `business.immitrip.com`), HIMMIH Ads (`src/ads`, `ads.immitrip.com`), staff console (`src/console`) |
| API | One Cloudflare Worker (`worker/index.ts`, ~6 800 lines) plus `worker/*` modules; separate Workers for realtime chat, the chatbot queue consumer, social moderation and the console | `wrangler.worker.jsonc` and siblings |
| Edge state | Durable Objects (`RateLimiter`, `AiAssistant` per user, `FeedPoolRefresher`), KV (`CACHE_KV`), R2 (`MEDIA`, `SEARCH_INDEX`), Hyperdrive, Queues, Analytics Engine, Upstash Redis (cache only) | `wrangler.worker.jsonc` |
| Database | Supabase Postgres, RLS on every table, SECURITY DEFINER RPCs for every money and authorization rule; 379 migrations, production at `20261017100000` | `supabase/migrations` |
| Pages | Cloudflare Pages project `immi7` proxies `/api/*` to the Worker through a service binding (`functions/api/[[path]].ts`) | `functions/` |
| AI providers | Cloudflare Workers AI through AI Gateway (GLM-5.3-Flash, GLM-4.7-Flash, Llama 3.2 3B), the generation model (3.1 Flash-Lite for vision, 2.5 Flash fallback), the third-tier chat fallback (optional) | `worker/index.ts` provider chain |
| Billing | The member chooses: **card** through HandyPay (hosted checkout + signature-verified webhook, `worker/billing/payments/`; it replaced the Stripe Checkout this record first found) or **manual bank transfer** (credit packs and AI plans: payment claim, then staff activation; Ads deposits: a staff-confirmed request). Card is closed until the go-live steps of `docs/runbooks/handypay.md` | `worker/billing/`, `supabase/migrations/*ai_credits*`, `*recurring_billing*`, `*payments_core*` |

Environment variable **names** (values live in Wrangler secrets, never in the repository):
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (webhook only), `SIGNING_SECRET`,
`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `AI_GATEWAY_ID`, `CF_AI_GATEWAY_TOKEN`, `GEMINI_API_KEY`,
`OPENAI_API_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `AI_REVIEW_SIGNING_KEY`,
`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `AI_ASSISTANT_V2` (`on` in production),
`DB_JOBS`, `MENTORING_VIDEO`. Browser: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_MAPTILER_KEY`,
`VITE_TURNSTILE_SITE_KEY`, `VITE_PERF_ENDPOINT`.

## 2. Panfilo.AI as it exists

- **Entry points**: `POST /api/ai/turn` (v2, the journey's discovery chat and the interview
  simulation), `POST /api/chat` (legacy streaming chat with a client-built system prompt),
  `POST /api/generate` (the generation model, one-shot/vision), `POST /api/ai/document-review` (signed verdicts).
- **Conversation store**: one SQLite Durable Object per user (`worker/ai/assistant.ts`), EU
  jurisdiction, owner pinned, one turn at a time per user.
- **Prompts**: pure modules shared by the Worker and the page — `src/lib/panfiloDiscovery.ts`
  (`discovery@5`), `src/lib/panfiloInterview.ts`, `src/lib/panfiloBrain.ts` (admin instructions in
  `journey_ai_instructions`, budgeted at 24 000 characters), `src/lib/panfiloPlatform.ts` (the
  platform's sections and the items found for the conversation), `worker/ai/safety.ts` (server rules
  that no caller can remove).
- **Structured output today**: text markers parsed by `src/pages/MyJourneyPage.tsx` —
  `[FIELD_REQUEST]`, `[FIELD_SET]` (writes `journey_profiles` fields from a whitelist),
  `[DOCUMENT_REQUEST]` (inserts `journey_documents`), `[FINAL_PLAN]`, `[YESNO_CHECK]`.
- **Context tools (deterministic, pre-turn)**: `worker/ai/platformContext.ts` reads the user's own
  words, looks up jobs, housing, groups, specialists, scholarships, events, articles and countries
  from the platform cache, hydrates them as the user (`search_hydrate_v1`), and the answer's links
  are checked afterwards (`keepKnownPlatformLinks`).
- **Money**: `ai_begin_turn` → model → `ai_settle_turn` / `ai_release_turn` (`worker/ai/usage.ts`),
  priced per model (`ai_model_prices`), metered per feature (`ai_credit_costs`: `glm_chat`,
  `gemini_generate`, `gemini_vision`), plan allowances then credits, compliance lock honoured.
- **Streaming**: the Worker's own SSE protocol (`start`, `delta`, `done`, `error`) with keep-alives;
  the client is `src/lib/aiAssistantClient.ts`.
- **Model function calling**: not used anywhere yet. The chat-completions endpoint the Worker
  already calls accepts `tools`; this is the extension point for the typed tool layer.

## 3. Data model already present (reused, not rebuilt)

| Master-prompt entity | Existing object | Notes |
|---|---|---|
| UserProfile | `profiles` (+ `profiles_private`), `journey_profiles` (origin, destination, visa type, goal, budget, timeline, `current_stage` with the 11 canonical stages) | `journey_profiles` is one row per user and is the immigration profile |
| RelocationPlan | `journey_profiles` + `journey_ai_outputs.discovery_plan` | the journey IS the plan; a separate plan table would duplicate it |
| RelocationTask | `journey_tasks` (`title`, `due_date`, `is_completed`) | too thin for an action plan: no status, priority, stage, source or ordering |
| DocumentMetadata | `journey_documents` + `journey_document_ai_reviews` (signed verdicts) | complete |
| Budget / BudgetItem | `journey_profiles.initial_budget`, `journey_expenses` (actual spend) | no planned items |
| Milestone | none (stages only) | missing |
| Notification / NotificationPreference | `notifications` (member reads/marks only; writers are SECURITY DEFINER functions), `user_content_preferences` | reuse; new notifications must be written by a definer function |
| JobListing / JobApplication / SavedOpportunity | `talent_jobs`, `talent_applications`, `saved_items.job_id` | HIMMIH Talent, internal organizations only |
| AccommodationOption | `accommodations` (internal listings) | real |
| TravelSearch / BookingReference | `bookings` (specialist services only) | no travel provider integration exists |
| ServiceProvider | `business_profiles` (specialists) | real |
| Organization / OrganizationMembership | `organizations`, `organization_members` (9 roles), `organization_invitations`, `organization_audit_logs` | HIMMIH Business, RBAC in Postgres (`business_require`, `business_can`) |
| EmployeeRelocationCase | none | missing |
| Subscription | `ai_subscriptions` + `ai_plans` | manual activation by staff, or a HandyPay card subscription (closed until go-live); both write the same rows, told apart by `source` |
| AuditEvent | `organization_audit_logs`, `financial_audit_logs`, `ad_audit_logs`, `moderation_log` | none for the member's own journey writes |
| OfficialSource / SourceVerificationRecord | none | missing |
| DestinationAssessment / ImmigrationPathway | none (the discovery chat's `[FINAL_PLAN]` is free text) | missing |

## 4. Security and operational rules found (and kept)

- Every text field is untrusted: `src/lib/textSecurity.ts`, `sanitize.ts`, `safeUrl.ts`; the database
  event trigger attaches text/link validation to every new text column (`*url`, `*link`, `*website`
  columns are validated as links).
- New Worker JSON bodies go through `readBoundedJson`; unauthenticated routes must be listed in
  `PUBLIC_API_PATHS`; the security gate (`npm run security:check`) also enforces the media, CSP,
  cookie and host-isolation invariants.
- `scripts/direct-db-audit.mjs` is a ratchet at **705** direct browser → Postgres calls (exactly at
  the ceiling today): a new screen must read through a Worker route, not add `supabase.from()`.
- The browser must take its bearer token from `freshAccessToken()` (never React state).
- New tables: RLS on, explicit REVOKE then least-privilege GRANT, SECURITY DEFINER functions with
  `set search_path = pg_catalog, public`, grants to exactly one role.
- Tests: Vitest (351 files, 4 707 tests, all green at `df28f2d`), disposable-database SQL suites
  (`supabase/tests/run_*_db_tests.sh`), live-database suites that read `.mcp.json` locally (never in CI).
- Four locale files must keep identical key sets (`src/lib/i18n/locales.test.ts`).
- Production: no deploy, no migration, no data change from this session. Migrations here are
  additive and reviewed; applying them is the owner's explicit step.

## 5. Critical risks and missing credentials

| Risk / gap | Consequence | Decision |
|---|---|---|
| No travel provider (flights, hotels, insurance) credentials or contracts | Travel search and booking cannot be real | Build the provider interface and the booking-reference model; the search tool answers "no provider configured" and the UI says so. **Pending integration.** |
| No external job source authorized | Job matching can only use HIMMIH Talent | Internal adapter only, immigration-aware ranking on real job fields; external adapter interface left unimplemented and marked pending. |
| No web retrieval infrastructure for official sources (AI Search is bound but `SEARCH_AI_ENABLED` is `false`) | The assessment cannot cite what it cannot read | Curated `official_sources` registry (government portals per country/topic) seeded in the migration; the model may only cite ids from the list it is given; costs and timelines without a source id are dropped by the validator. |
| The card processor had no subscription mode (Stripe, then) | Subscriptions were activated by staff | Superseded: card subscriptions now go through HandyPay (`/subscription-sessions`), **inert** until `payment_settings.card_mode` leaves `off` and a plan is enabled for card; the Stripe price column is dropped by the contract migration. Activation of live billing needs the owner's explicit go. |
| GLM function-calling reliability unknown in production | A tool loop may receive no tool calls | The dashboard assistant degrades to a plain answer; every tool is also reachable directly from the dashboard (`/api/ai/tools/run`), so product value does not depend on the model's compliance. |
| `MyJourneyPage.tsx` (5 100 lines) reads `journey_tasks.is_completed` | Changing the task model could break the journey page | Columns are added, never removed; `is_completed` is kept in sync with `status` by trigger in both directions. |
| Direct-DB ratchet at the ceiling | A new direct read fails the build | All new reads go through Worker routes that call RPCs as the user. |

## 6. What is reusable, as is

`readBoundedJson`, `allowRateLimit` (per-user DO limiter), `getUserIdFresh`, `callUserRpc` /
`callUserSelect` / `callUserWrite`, `beginAiTurn` / `settleAiTurn` / `releaseAiTurn`,
`runJourneyModelChain`, `verifyHandyPaySignature` (worker/billing/handypay/signature.ts), `paymentsServiceRpc` (worker/billing/payments/service.ts), the SSE pipeline in
`worker/ai/turn.ts`, `formatPlatformGuide` / `keepKnownPlatformLinks`, `PageHeader`, `UiEmptyState`,
`ConfirmDialog`, `AiUsageBanner`, `PanfiloLink`, `VISA_PROCESS_STAGES`, the Business gateway's RPC
allowlist and `business_require()`.

## 7. Implementation checklist (stages)

- [x] A. Discovery (this document)
- [ ] B. Foundation: additive migration (action plan, milestones, budget items, assessments,
      official sources, audit, entitlements, dashboard RPC) + Panfilo typed tool layer
- [ ] C. AI Immigration Assessment (validated, source-bound)
- [ ] D. Intelligent Immigration Dashboard (`/relocation`)
- [ ] E. Immigration-aware job matching (internal source)
- [ ] F. Travel and relocation marketplace interfaces (accommodation real; travel pending)
- [ ] G. Relocação (HIMMIH Business product): employee relocation cases
- [ ] H. Monetization: server-side entitlements; subscription checkout + webhook (inert)
- [ ] I. Hardening: gates, tests, docs, report
