# Immitrip platform — implementation log (2026-10-22)

Companion to `00-discovery.md`. What this change builds, what is real, what is scaffolded, and what
is deliberately left inert until a product or billing decision is taken. Nothing here is deployed;
no production migration was run; no production data was changed.

## What is real (works end to end once the migrations are applied)

### Panfilo.AI typed tools (Stage B)
- `worker/ai/tools/` — registry of 24 tools (19 reads, 5 writes; the booking tools since 2026-10-24), closed-object input validation
  (`schema.ts`), HMAC confirmation tokens for consequential writes (`confirm.ts`, 10-minute TTL,
  bound to user + tool + canonical args), executor with entitlement and rate checks (`executor.ts`).
- `POST /api/ai/tools/run` (reads: 120/min, writes: 60/h) and `GET /api/ai/tools`.
- The assistant that uses them (`worker/ai/toolTurn.ts`): tool rounds run inside the metered call,
  reads execute as the member (RLS), writes become **proposals** the member confirms on a card; the
  model never writes on its own say-so. Since 2026-10-24 it is no longer a chat of its own: it is the
  Painel de Viagem's one general Panfilo.ai (see "One general Panfilo.ai in the Painel de Viagem"
  below). The assistant id `dashboard` is still answered by the Worker, for a browser that has not
  reloaded after the deploy, and nothing in the new front end sends it.

### Intelligent Immigration Dashboard (Stage D) — the Relocação tab of the Painel de Viagem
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
  `/relocation` is no page any more: the route redirects a member to `/my-journey?tab=relocation`
  (a visitor to `/auth`), so a saved link keeps working and there is one place for the dashboard.
  The view loads only when the tab opens, and the dashboard is requested then, not with the page.
  It needs the 22 Oct backend (migrations, Worker): without it the tab shows
  "Não foi possível carregar o painel" with a retry button.

### One general Panfilo.ai in the Painel de Viagem (2026-10-24)
The owner's rule: the panel has **two chatbots** — Panfilo.ai (the Início tab) and the interview
simulator (the Entrevista tab) — and the Relocação tab's own assistant moves into the first, with
every function and system it had. Done as one v2 turn, `panelPlan` (`worker/ai/panelTurn.ts`), on the
`discovery` assistant, so the conversation, its history, the usage meter and the opening are the
discovery chat's:
- **The discovery protocol is untouched**: the guided questions, `[FIELD_REQUEST]`/`[FIELD_SET]`,
  `[DOCUMENT_REQUEST]`, `[FINAL_PLAN]`, `[YESNO_CHECK]`. `buildDiscoveryFastSystemPrompt` takes an
  optional `panel` block (role, tool rules, the plan's state, whether to skip the opening check); with
  no block its output is byte-identical (the 15 existing prompt tests pass unchanged).
- **The tools and the plan come with it**: the typed tools (24 since the booking tools), the plan as `relocation_dashboard_v1`
  reads it (in the prompt), the proposals that wait for the member (cards in the conversation,
  `src/components/ai/AssistantProposals.tsx`, confirmed through `POST /api/ai/tools/run` with the
  server's token), the day's summary ("Resumo do dia") and the platform lookup the discovery chat always
  had. Prompt versions: `panel@2` for the panel turn; `discovery@8` for the discovery text (the
  platform guide now links `/my-journey?tab=relocation`).
- **Opening by stage**: a member who is still exploring (`journey_profiles.planning_stage =
  "exploring"`) gets exactly the discovery opening and the opening understanding check; a member with a
  plan gets the plan assistant's opening and no check.
- **Streaming is kept**: every call is a streamed provider call carrying the tool list
  (`worker/ai/toolStream.ts` peeks the first events to tell an answer from tool calls), so an ordinary
  turn is still written token by token in ONE call; a tool turn is streamed(tools) → run the tools →
  streamed answer (two calls). A provider that is down ("outage") skips the tool rounds and the final
  chain answers; one that refuses the tool list ("refused") falls back to plain tool rounds. The
  answer is never cut at the tool rounds' 1,024-token cap (`allowDirect: false`).
- **Cost**: the tool list adds prefill tokens to every panel turn (reserved up front with
  `toolTurnReservation`). Function calling and streaming with the production GLM model have not been
  exercised live; the code degrades to a plain answer when the provider does not call tools.
- **Browser**: the Relocação tab keeps a card ("Panfilo.ai no painel" / "Resumo do dia") that opens the
  Início chat in place (`openAssistant` in `MyJourneyPage.tsx`) and sends the summary once the history
  is on screen. An account the server keeps on the old `/api/chat` path (`discoveryEngineRef ===
  'legacy'`) cannot use tools, so the card and the plan-member entry are not drawn for it.
- **Other overlaps in the panel**: first reported here, then resolved on the owner's request (see "The
  Painel de Viagem draws each thing once" below).
- **Tests**: `worker/ai/panelTurn.test.ts`, `worker/ai/toolStream.test.ts`, `src/lib/panfiloDashboard.test.ts`,
  `src/components/ai/AssistantProposals.test.tsx`, the integration cases in `worker/index.test.ts` and
  the source rules in `src/pages/relocationPages.test.ts` (two assistants in the browser, no chat in
  the Relocação tab, the card opens the Início chat, proposals are confirmed on a card).
- **Deploy**: this needs the Worker (`npm run cf:deploy`) as well as Pages, after the 22 Oct migrations.
  Nothing is deployed from this branch by the assistant.

### The Painel de Viagem draws each thing once, and its places link to each other (2026-10-24)
The owner's rule: "veja mais coisas que estão repetidas, mantendo todas funcionalidades; tudo deve estar
interligado". An audit of every tab with real-shaped data found the same rows drawn twice. Each is now
drawn in one place; the others summarise it and open it. No function was removed.
- **The open tab is the address** (`MyJourneyPage.tsx`, `src/lib/journeyTabs.ts`): `activeTab` is read
  from `?tab=` on every render and switching tabs rewrites it in place (`replace`, so no history entry
  per tab, as before). Before, the tab was read once at mount, so a link to `/my-journey?tab=…` from
  inside the page — the Relocação documents card, Panfilo.ai's own link to the Relocação tab — changed the
  address and showed nothing. A handler that ends after the member left the page cannot pull them back
  (`pageMountedRef`). A tab opened from a card scrolls the tab strip into view (`openTabFromCard`).
- **Tasks: one list.** The Relocação action plan and the "Mais" tab's "Tarefas" both showed
  `journey_tasks` (the "Mais" one wrote straight to the table, with `is_completed` only). The action
  plan is now the one list: the next tasks, and on request every task, the completed last, each
  reopenable (`GET /api/relocation/dashboard` adds `tasks_all`, read as the member and ordered by
  `worker/relocation/tasks.ts`; an older Worker that does not send it leaves the plan as it was). "Mais"
  keeps Cursos and Notas and has a card that opens the plan. Two direct table writes went with it
  (direct-DB ratchet 690 → 688).
- **Stage and progress: once**, in the card above the tabs. The Relocação overview no longer draws a
  second stepper (with the 11 process stages, where the card above counts 6 phases) nor a second
  progress bar: it links to the step-by-step process (`/process`), and the task progress moved into the
  action plan, where the tasks are.
- **Documents**: the Relocação card shows the counts, how many need correcting and the next document to
  send; it opens the Documentos tab for the rest (it listed raw status codes before).
- **Budget**: planned against spent stays in the Relocação card; "Ver despesas no Controlo Financeiro"
  opens the tab where expenses are recorded line by line.
- **Notifications**: the Relocação card that repeated the app's bell is gone; the bell and
  `/notifications` are where they live.
- **Início alerts** open the tab that deals with them (Documentos at level 1; Controlo Financeiro), and
  read once ("Tens 2 documentos pendentes no Nível 1." — it said "no Nível Nível 1").
- **Currency**: Controlo Financeiro and the low-balance alert showed every amount in US$ whatever the
  plan's currency (only the initial budget used it). Every amount of the journey is now read in the
  plan's `budget_currency` (`src/lib/journeyMoney.ts`).
- **Tests**: `src/components/relocation/RelocationCards.test.tsx` (the plan's full list, the cards'
  links), `src/lib/journeyMoney.test.ts`, `worker/relocation/tasks.test.ts`, the `tasks_all` case in
  `worker/index.test.ts` and the source rules in `src/pages/relocationPages.test.ts`.

### Panfilo.ai: real items are links, and it books a service the member confirms (2026-10-24)
- **Groups and every other real item are clickable**: the panel turn and the discovery turn link the
  exact title of every real item a tool returned in this conversation (a group, a specialist, a job, a
  product…) to its page, server-side, before the text is stored (`linkNamedItems` in
  `src/lib/panfiloPlatform.ts`; titles shorter than 8 characters or generic words are left alone; at
  most 8 links per answer). Only links of the platform survive (`keepKnownPlatformLinks`), and the chat
  opens them inside the app (`PanfiloLink`).
- **Booking**: three tools — `get_specialist_services` (the specialist's services, as `booking_menu`
  reads them as the member), `get_service_slots` (the real free times, from the shared weekly cache the
  booking page uses, in the member's zone) and `book_service` (a consequential write). `book_service`
  re-reads the service and checks the time is still offered (`prepare`), and its confirmation token
  signs the facts the card shows (`preview`), so Confirm books exactly what the member saw; it then runs
  `booking_create` as the member — every rule of a booking made on the specialist's page applies, and a
  refusal comes back in the member's language.
- **The card** (`AssistantProposals.tsx`, "Marcação proposta") is the booking's own review
  (`BookingReviewRows`, shared with the booking flow's review step): service, specialist, mode, time in
  the member's zone, length, price, how it is confirmed, the note, and "Depois de confirmares, vês esta
  marcação em **As minhas marcações**" as a link to `/reservations`. Nothing is booked until Confirmar.
  After it, the line under the cards says "Pedido enviado" (or "Marcação confirmada") with "Ver as minhas
  marcações", and the bookings queries are refreshed. Panfilo.ai's own answer always carries the link
  too (`reservationsNote`, guaranteed by the server when the model leaves it out).
- **Prompt versions**: `panel@2`, `discovery@8`.
- **Tests**: `worker/ai/tools/executor.test.ts`, `worker/ai/tools/confirm.test.ts`,
  `worker/bookings/api.test.ts`, `worker/ai/panelTurn.test.ts`, `src/lib/panfiloPlatform.test.ts`,
  `src/components/ai/AssistantProposals.test.tsx`, `src/lib/relocationClient.test.ts` and the booking
  cases in `worker/index.test.ts`. Live booking through the production model has not been exercised.

### Panfilo.ai suggests HIMMIH video sessions for the member's case (2026-10-24)
The owner's request: Panfilo.ai can also suggest services held by video call — the mentoring sessions
that already exist on the platform — according to each kind of case.
- **The case** (`worker/specialists/caseKinds.ts`): work, study, family (reunification), business
  (investment, own company), nomad (remote work), retirement (own income) or tourism, read from the plan
  — the goal the member chose (`journey_profiles.goal_type`), then the visa they named (its words, or a
  Portuguese D1…D8 code), then the purpose they described — in the four app languages. A plan that says
  none gives no case; nothing is guessed. Panfilo.ai may also pass the case the member states in the
  conversation (`case`), which wins over the plan's.
- **The sessions** (`search_mentors`, `worker/specialists/mentoring.ts`): every listed service that books
  as a HIMMIH video call (`services.video_mode` optional/only) carries `fit`: `"case"` when its title or
  description is about the case (a job interview or CV for work; the application, a scholarship or the
  student visa for study; reunification for family; company and taxes for business…), `"immigration"`
  when it is about emigration in general (visa, residence, consulate, documents), else by the
  specialist's directory area. A session that fits the case ranks its specialist first — before where
  they are, since a video session is held from anywhere. The answer says the case and where it came
  from (`case`, `case_from`), and is shorter by default (6) so it reaches the model whole.
- **The chat**: a rule of the panel prompt (`panel@3`): when it helps — the member asks for guidance,
  is stuck, or prepares an interview, an application or the visa — Panfilo.ai suggests up to 3 sessions
  that fit the case, with the specialist, the length and the price the tool returned, never in every
  answer; it books one by video (`book_service`, mode `"video"`) on the card the member confirms, which
  says it is a HIMMIH video call and that the "Entrar" button appears in As minhas marcações 10 minutes
  before. When video sessions are not open on the platform (`MENTORING_VIDEO`), it says so. A session's
  title is a link to the page where it is booked (`platformItemsFromToolResult`).
- **Cache**: the shared services list (`himmi:v2:panfilo:services`) now holds each service's description,
  cut to 240 characters before it is cached; an entry cached before the deploy has none until it
  renews (titles are still read), or deleting the key renews it at once.
- **Tests**: `worker/specialists/caseKinds.test.ts`, `worker/specialists/mentoring.test.ts`, the case
  cases in `worker/ai/tools/executor.test.ts`, `worker/ai/toolTurn.test.ts`,
  `worker/cache/panfiloPlatform.test.ts`, `src/lib/panfiloDashboard.test.ts`. Not exercised with the
  production model.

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
> **Superseded (2026-11-01).** The Stripe wiring described below was replaced by HandyPay card
> payments next to the unchanged manual bank-transfer flows (the member chooses). The Stripe
> columns, tables and handlers were removed by the card payments release; the design, the
> go-live steps and the rollback are in `docs/runbooks/handypay.md`. Everything below is what
> Stage H shipped at the time, kept as the record.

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
| Card billing (HandyPay; was Stripe) | Inert | No catalogue to create: sessions are inline. Needs the secrets `HIMMIH_PAY` and `HIMMIH_PAY_WEBHOOK_SECRET`, the registered webhook endpoint with `REQUIRED_WEBHOOK_EVENTS`, an item enabled for card and `card_mode` moved from `off` by the owner, all in the order of `docs/runbooks/handypay.md`. Self-service cancel is the first-party `POST /api/billing/cancel`. |
| GLM tool calling | Untested live | `callJourneyModelWithTools` sends `tools` in the chat-completions shape; if the model ignores them the turn degrades to a direct answer (no tools, no writes). |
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
  (tool confirmation tokens). Card payments: `HIMMIH_PAY` (the HandyPay key) and
  `HIMMIH_PAY_WEBHOOK_SECRET` (plus `HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS` only while a secret is
  being rotated); packs, plans and Ads deposits share the one webhook endpoint. There is no
  `STRIPE_*` secret any more.
- Travel (optional, pending): `TRAVEL_FLIGHTS_API_KEY`, `TRAVEL_FLIGHTS_API_BASE`.
- No external job board credential exists or is read: jobs are HIMMIH Talent only.
- Business flag to open the product: `business.relocation.enabled` in `business_settings` (staff,
  from the Business admin page).

## Gates run on this change
- `npm run lint`, `npx tsc --noEmit -p worker/tsconfig.json`: pass.
- `npm run security:check`: pass (route audit: 80 HIMMIH, 28 Business routes; direct-DB ratchet 688/690
  after the Painel de Viagem dedupe of 2026-10-24).
- Disposable DB suites: Business (9 suites incl. relocation) and relocation (foundation + Stripe): pass.
- Unit suites: `vitest run` passes (JobPosting included); the production build passes.

## Deployment
Not deployed. Production deployment and migrations require explicit approval and are run from
the owner's machine with the deploy prompt; this session never holds a Cloudflare token.
