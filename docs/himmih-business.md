# HIMMIH Business (business.immitrip.com)

HIMMIH Business is a third product surface on the same platform as HIMMIH (social) and HIMMIH Ads:
same Supabase project and `auth.users` identity, same Worker (`immigration`), same Pages project
(`immi7`). It has its own document, bundle, session, API prefix and database objects.

## 1. Architecture

| Layer | HIMMIH Business | Notes |
|---|---|---|
| Document | `business.html` → `src/business/entry.tsx` | No social or Ads module, CSS or Service Worker. |
| Host router fallback | `src/main.tsx` → `src/business/main` | Whatever HTML the host receives, only Business runs. |
| Host detection | `src/surface.ts`, `worker/ads/hosts.ts` | Exact hostnames only: `business.immitrip.com`, `business.localhost`. |
| API | `/api/biz/*` (`worker/business/api.ts`) | Not `/api/business/*`: HIMMIH already serves `/api/business/suggestions`. |
| Session | `__Host-himmih_business` | Host-only, HttpOnly, Secure, SameSite=Strict, 12 h, AES-GCM (HKDF salt `himmih-business`). |
| Shared SSO mechanics | `worker/sso/core.ts` | Also used by Ads with its frozen parameters; a fixture test proves existing Ads cookies still open. |
| Sign-in | `immitrip.com/business-sso` → `business.immitrip.com/auth/callback` | PKCE, 60 s single-use code, grant table `platform_sso_grants` with `audience = 'business'`. |
| Database | `supabase/migrations/20261004200000_himmih_business_core.sql` | SECURITY DEFINER RPCs; RLS on every table; tax IDs have no client grant at all. |

### Host isolation
- `business.immitrip.com`: only `/api/biz/*`, `GET /api/public/*` and `GET /media/*` reach the Worker; every other backend path is 404. `/api/ads/*` is 404 (Ads gateway runs first).
- `immitrip.com`: `/api/biz/*` is limited to `POST /api/biz/sso/start`.
- `ads.immitrip.com`: `/api/biz/*` is 404.

### Separation from Ads
- Different cookie and HKDF key, different CSRF tokens (tested), different grants table and audience.
- Business membership grants nothing in Ads. Linking ad accounts to organizations is a later, staged migration (`business.adsIntegration.enabled`).

## 2. Data model (Phase 1)

`organizations`, `organization_members` (OWNER, ADMIN, RECRUITER, HIRING_MANAGER, PARTNER_MANAGER,
BILLING_MANAGER, ANALYST, MEMBER), `organization_invitations`, `organization_tax_ids`,
`organization_verifications`, `organization_audit_logs` (append-only), `business_settings`
(flags), `platform_sso_grants`, `user_roles.business_role` (staff).

- Tax ID is required, normalized, checked (Portuguese NIF check digit), unique per country, never
  readable by clients; RPCs return `•••• 1234`. Owners/admins can reveal it; every reveal is audited
  without the value. Changing it drops verification.
- Organizations are not `business_profiles` (public pages). An organization may link one of its
  owner's own active pages.
- Invitations go to existing HIMMIH accounts by e-mail; the answer is identical for unknown
  addresses (no account discovery). The invitee gets a HIMMIH notification linking to `/business-sso`.

## 3. Rollout flags (all OFF)

| Flag | Opens |
|---|---|
| `business.enabled` | Business for every signed-in user (staff always have access) |
| `business.talent.enabled` | HIMMIH Talent |
| `business.partners.enabled` | Partners V1 |
| `business.adsIntegration.enabled` | Ads linking and "Promote with Ads" |
| `business.plans.enabled` | Plans: inviting, publishing jobs, Talents and Panfilo.ai need a plan or the free month (§4g) |
| `business.panfilo.enabled` | Panfilo.ai for business: the chat, its allowance and its credits (§4h) |

While `business.enabled` is off, the SSO issue itself is refused for non-staff.

## 4. Tests

| Suite | Command |
|---|---|
| Database authorization (RLS, roles, tax-ID privacy, SSO audience/replay, audit) | `BUSINESS_TEST_DATABASE_URL=postgresql://…/business_test supabase/tests/run_business_db_tests.sh` |
| Worker (host isolation, cookie, CSRF, allowlist, SSO, redaction) | `npx vitest run worker/business worker/sso` |
| Shell isolation, routing, dictionaries, permissions mirror | `npx vitest run src/business src/surface.test.ts src/hostRouting.business.test.ts` |
| Rewrite rule | `npx vitest run scripts/business-entry-rewrite.test.mjs` |
| Gates | `npm run security:check` (Business invariants added to the security gate and route audit) |

## 4a. HIMMIH Talent (phase 2)

Migration `20261004210000_himmih_business_talent.sql` (flag `business.talent.enabled`, OFF):
`talent_jobs`, `talent_applications`, `talent_application_events` (append-only),
`talent_notes` (team only), `talent_interviews`.

- No external application path: a CHECK forbids links and e-mail addresses in job title and
  description; the only way to apply is `talent_apply()` with the member's own session.
- Publishing requires a VERIFIED organization. Pipeline: APPLIED → SCREENING → INTERVIEW → OFFER
  → HIRED / REJECTED; WITHDRAWN belongs to the candidate. Candidates are notified of interviews,
  offers and final decisions (HIMMIH notifications, link `/jobs/applications`).
- CVs: private PDF (≤ 5 MB) through `/api/upload` bucket `talent-cv`; reviewers download through
  `GET /api/biz/talent/cv` (database-authorized, sandboxed attachment, recorded as `CV_VIEWED`).
- immitrip.com: `/jobs` (open jobs, signed-in), `/jobs/:id` (public detail via
  `/api/public/job` → `talent_get_public_job`), `/jobs/applications`. The Home rail reads
  Talent; the fake placeholder jobs were removed.
- Legacy `public.jobs`: closed for writes by this migration (it was empty), then retired by
  `20261004220000_himmih_business_talent_retire_legacy_jobs.sql`: search projection,
  recommendations (`rec_surface_jobs`, so open Talent jobs reach members through the same ranking
  as the feed), sitemap and `saved_items.job_id` now point at `talent_jobs` (only OPEN jobs of
  verified, active organizations are public: `talent_job_publicly_open`), and the table and
  `public_job()` are dropped. Saving jobs works again (`/saved/all?filter=jobs`).
- Tests: `supabase/tests/business_talent_authorization.sql` (run by `run_business_db_tests.sh`),
  `worker/talentCv.test.ts`, `worker/business/business.test.ts` (CV route).

## 4b. Professional Profile ("Perfil Profissional")

Migration `20261004230000_himmih_business_talent_profile.sql`: one structured CV per HIMMIH
account (no separate login), required to apply; a PDF stays an optional attachment.

- Tables: `talent_profiles` (+ experiences, education, certificates, skills, languages, tags,
  references) and `talent_profile_events` (append-only). RLS: owner read only; every write goes
  through `talent_profile_save(expected_version, header, changed sections)` — optimistic
  concurrency, named keys only, database limits on every field and list.
- Visibility: `private` | `recruiters` (default) | `public` = signed-in HIMMIH members with the
  link, never anonymous. Phone, e-mail and address are each hidden by default with their own
  visibility; references are never public. Filtering happens in one place,
  `talent_profile_json(id, audience)`.
- Applying stores `talent_applications.profile_snapshot` (the recruiter view at that moment); later
  edits or deletion never change what an organization received. Recruiters read it with
  `business_talent_application_profile` ("As sent" / "Latest version" if still shared).
- immitrip.com: `/jobs/profile` (editor), `/jobs/profile/:id` (public view, signed-in only),
  Talent tabs on `/jobs` (Jobs, Applications, Saved, Professional Profile).
  - A new profile is prefilled in the member's browser from their own social and journey profile
    (`src/components/talentProfile/prefill.ts`); contact details are never copied.
  - Editor: one section at a time beside a live preview; on a phone, Edit / Preview tabs.
  - Autosave 1.5 s after the last edit, sending only the changed sections
    (`src/talentProfile/autosave.ts`); never one write per keystroke.
  - Printing / "Save as PDF" uses the browser; no PDF is generated or stored.
- Shared CV module `src/talentProfile/` (framework-free, plain CSS) is used by both apps and is
  the only non-Business code the Business bundle may reach besides the listed helpers
  (`src/business/shellIsolation.test.ts`). Photos: bucket `talent-photos` (JPEG/PNG/WebP ≤ 5 MB,
  the database accepts only the caller's own upload path).
- CV styles (`src/talentProfile/styles.ts`, migrations `20261005220000` … `20261005250000`
  `…talent_profile_styles*.sql`): 15 styles — 10 African, 2 European, 1 Canadian, 1 from the
  Americas and the HIMMIH classic (the default) — and 7 colours. The earlier HIMMIH layouts
  `modern`, `minimal`, `executive` are still accepted and rendered but no longer offered. A style
  is one of four layouts plus a `.tp-style--<id>` class in `cv-styles.css`.
  - African styles, in the product's order, original drawings after African craft: Panfilo (kente
    weave, tribal triangles), Bekombe (tribal bands in the margins), Cumbo (mud cloth), Lenvo (sona
    / lusona sand drawings of Angola), Dambo (spirals and rings), Empunú (sun mandala around the
    photo, fish scales), Baoba (imbondeiros), Kitoko (patchwork border), Nzau (elephants on a
    savanna wave), Bakama (carved masks, eyes, suns). Each drawing is a monochrome SVG mask in up
    to three tones of the CV colour (deep, accent, pale) — no yellow, red or gradients — in frames,
    bands and margins, never under text. No web fonts or images are downloaded.
  - The editor's Design section shows one region at a time with real, inert thumbnails of the
    member's own CV; picking a style also applies its colour. `src/talentProfile/styles.test.ts`
    keeps the app's list equal to the database check constraints and rejects gradients,
    downloads, yellow and red.
- Performance: the editor (≈16 KB gzip), its CSS (≈2 KB), the CV styles (≈8 KB gzip) and the
  recruiter CV card are lazy chunks; nothing is added to the app's critical path.
- Tests: `supabase/tests/business_talent_profile_authorization.sql`, `src/talentProfile/*.test.ts`,
  `src/components/talentProfile/prefill.test.ts`.

## 4c. HIMMIH Ads integration and HIMMIH Partners V1

Migration `20261005200000_himmih_business_ads_partners.sql` (flags `business.adsIntegration.enabled`,
`business.partners.enabled`).

- Ads: `ad_accounts.organization_id` (nullable, additive). Link/unlink needs an owner on both sides
  (Ads OWNER of the account + Business OWNER/ADMIN); linking grants nobody Ads access. Business shows
  aggregates only (`business_ads_overview`: accounts, active campaigns, spend this month) and opens
  ads.immitrip.com on the account (`?account=`, honoured only for the person's own accounts).
- Promote a job: open jobs show "Promote with HIMMIH Ads" for accounts where the recruiter already
  writes campaigns (`business_ads_promote_targets`); Ads prefills the campaign from
  `ads_talent_job_reference` (account ↔ job organization ↔ membership ↔ open job, public facts only).
- Partners: verified organizations apply once (type, offering, category, countries, website,
  commercial model); staff review in Business → Administration; approved partners create offers
  (each reviewed; any edit unpublishes until reviewed again; suspension pauses offers). Offer images:
  `POST /api/biz/partners/image` (session + CSRF + database check, then the measured image store shared
  with product photos and logos: the bytes are measured and judged, re-encoded or refused, counted against
  the organization's daily upload budget, ≤ 15 MB; the browser compresses first) under
  `partner-offers/<org>/`. Member-facing listing of offers is the next step.
- Tests: `supabase/tests/business_ads_partners_authorization.sql`, `worker/business/business.test.ts`.

## 4d. Jobs and Talents

The Talent product has two areas in Business: **Jobs** (`/jobs`, formerly `/talent`, which
redirects) — openings, applicants, pipeline — and **Talents** (`/talents`) — members' Professional
Profiles. Migration `20261005210000_himmih_business_talent_discovery.sql`:

- `talent_profiles.discoverable`: consent to appear in Talents. New profiles start ON (the editor
  says so at creation, switch in Privacy); the profiles created before it were set OFF. Never while
  private. Changes are recorded (`DISCOVERY_CHANGED`).
- `business_talent_search` / `business_talent_view_profile`: VERIFIED organizations with a Talent
  read role only; the 'member' audience (public contacts only, never references); each profile
  opened is recorded once a day per organization (`talent_profile_views`); Worker rate class
  `talent_search`.
- Tests: `supabase/tests/business_talents_authorization.sql`.

## 4f. Job: international mobility and requirements

Migration `20261005300000_himmih_business_talent_job_requirements.sql`. Optional job fields:
foreign candidates accepted (yes/no), accepted countries of origin (empty = any), minimum
experience (0–40 years), minimum education, up to 5 languages with level, up to 8 main skills.
Salary (min, max, currency, period), visa support and relocation already existed; benefits such
as flights, housing or family support stay in the description. `business_talent_save_job` takes
them as one optional `p_details` (an editor that omits it keeps them); candidates see them on
immitrip.com/jobs/:id ("Requirements and mobility"). Tests in `business_talent_authorization.sql`.

## 4e. Verification review, creation location, policies and account preferences

Migration `20261005260000_himmih_business_review_policies.sql`.

- Review page `/admin/verifications/:id` (staff only, `business_admin_verification_detail`, every
  view audited as `staff.verification_viewed`): organization (all fields, tax ID, linked HIMMIH page
  logo or the creator's photo), the request, the creating account (name, @username, e-mail, account
  date, profile location, organizations created, blocked state) with "Send a message"
  (immitrip.com/messages) and "HIMMIH profile", members, earlier requests, and the decision.
- Creation location: `organization_creation_locations` (RLS on, no client grants) stores the
  device's GPS fix (6 decimals), its accuracy and time, and the country/city Cloudflare saw the
  request come from (set by the Worker, `withNetworkLocation`; the browser's own values are
  discarded). Asked for only when the person presses "Share my current location"; required once
  the policy `business.organizations.requireLocation` is on. Members never see it.
- Administration has sections (Verifications, Partners, Policies, Settings), like Ads. Policies:
  location required, organizations per account (1–50), registration number / website required for
  verification — enforced by the database, changed by Business administrators, audited.
- Website addresses need a real host (`business_website_valid`).
- Theme and language follow the HIMMIH account: `?theme=`/`?lang=` on the link from immitrip.com,
  then `business_bootstrap.preferences` (profiles.theme / preferred_language); a change made in
  Business is saved to the account (`business_set_preferences`).
- Tests: `supabase/tests/business_review_policies_authorization.sql`, `worker/business/business.test.ts`.

## 4g. Plans: Passaport, Trip and VISA (USD), the free month and payments

`20261106160000_himmih_business_plans.sql` (not applied). Everything below is inert while the switch
`business.plans.enabled` is off: every check returns at once and nothing is gated.

- **Plans** (`business_plans`, edited in Administração › Planos and audited): Passaport 1 month
  $29, Trip 6 months $149, VISA 12 months $249, all in US dollars, with the same features — up to 10
  members (owner and pending invitations included), up to 10 open jobs, Talents and Panfilo.ai for
  business. A payment keeps its own copy of name, price and length; a later price change never
  changes what was paid. The plans are sold only on business.immitrip.com — never in the native app.
- **The free month** (`business_plan_settings`, 30 days with the Passaport places by default):
  once per organization — when HIMMIH verifies it while plans are on, or, for organizations
  verified earlier, the moment the switch is first turned on (trigger on `business_settings`).
- **Where an organization stands** (`organization_plans`): its free month, `paid_until` and
  `active_until` (the later of the two). One indexed row, read only by the paid actions.
- **What a plan opens** (checked in the database, `business_plan_require`): inviting
  (`business_invite_member`, patched in place: the places are checked before the account is looked
  up, so the answer still reveals nothing), opening a job (trigger on `talent_jobs`: DRAFT/PAUSED →
  OPEN), Talents (`business_talents_require`, patched in place) and Panfilo.ai for business
  (§4h). Pausing, closing, reading applications and the pipeline never need a plan.
- **Paying by bank transfer** (as the platform already sells plans and credits): a request with a
  reference `HB-XXXXXX-<complete name>-<UTC moment[location]>` (20261106170400) and the price fixed at that moment → the organization pays and sends the
  proof in the support conversation on immitrip.com → a Business administrator approves it
  (`business_admin_review_plan_request`) and the time is added after whatever the organization
  already has. One request waits at a time; unanswered requests expire after 30 days.
- **Paying by card** (20261106170300_business_card_payments.sql): the platform's card payments
  (HandyPay), exactly as HIMMIH Ads deposits. The ONE switch is the purpose `business_plan` in
  `payment_settings.card_purposes` (Admin › Pagamentos on HIMMIH TRIP, with the master card mode);
  the old `business.plans.cardPayments.enabled` row is retired. `GET /api/biz/billing/methods`
  (`payment_card_catalog_business`) says per plan whether the card is open; `POST /api/biz/billing/card
  {org_id, purpose, code}` → `payment_begin_business_checkout` (member's token: billing role, verified
  organization, plan on sale, no transfer waiting; the price is the database's) → the hosted page →
  back to `/plan?payment=return&checkout=<id>`, settled by `POST /api/biz/billing/confirm`, the webhook
  and the sweeper (`payment_apply_session` → `business_plan_extend`, once per checkout). A full refund or
  a dispute takes the time back (`business_plan_card_reversal`, keyed by OUR checkout id); a partial
  refund is only recorded. The line item says "HIMMIH Business plan - N months", never the plan's name.
- **HIMMIH staff**: reviewers read Administração › Planos; Business administrators change plans and
  the free month, approve or refuse transfers, offer a plan (recorded at no cost, with the reason)
  and end one. Everything is in the organization's activity.
- **When a plan ends nothing is deleted**: the daily task `business-plans-daily` (08:13 UTC, a
  minute no other job uses) pauses the organization's open jobs and warns owners, administrators
  and billing managers 7 days and 1 day before the end (HIMMIH notifications, push when the member
  allows it). Members, applications and the pipeline stay.
- **Permission**: `billing.manage` (owner, administrator, billing manager) chooses and pays.
- **Tests**: `supabase/tests/business_plans_authorization.sql` (in `run_business_db_tests.sh`),
  `worker/business/billing.test.ts`, `worker/business/business.test.ts` (checkout route),
  `src/business/plans/money.test.ts`, the dictionaries and server-message catalogues.

## 4h. Panfilo.ai for business

`20261106160100_himmih_business_panfilo.sql` (not applied; switch `business.panfilo.enabled`, OFF —
HIMMIH staff can use it while off, to prepare the launch). The same Panfilo.ai, for an organization.

- **The same chat** (AGENTS.md, "Panfilo.ai chats"): `business.immitrip.com/panfilo`
  (`src/business/panfilo/PanfiloPage.tsx`) is drawn with the shared parts of `src/panfiloChat/`
  — header, answers under the avatar and name with copy / read aloud / star (+ print or save as PDF),
  the blue status line, the composer with the session's usage line and no "+". The Business tokens
  are mapped onto the chat's variables (`panfilo.css`). The Markdown renderer moved to
  `src/panfiloChat/ChatMarkdown.tsx` (immitrip.com re-exports it).
- **The same engine**: `POST /api/biz/panfilo/turn` runs `runAssistantTurn` (`worker/ai/turn.ts`) —
  lock and history in the member's own object, money reserved before the model and settled from the
  provider's counts, the same SSE protocol, the same model chain and fallbacks. Each member keeps one
  conversation per organization (kind `biz_<organization>`), in an object of their own for business
  (`business:<user>`, EU), apart from their journey chats: a business turn never takes a journey
  turn's lock, and a hold a dead turn left is always given back to the ledger that holds it. The
  member's AI export and erasure on immitrip.com include it.
- **The same caps, on the organization**: `business_ai_begin_turn` / `settle` / `release` apply the
  platform's own session and weekly limits (`ai_plans`, the plan chosen per Business plan, VISA by
  default — Administração › Panfilo.ai), shared by the organization's team; past a cap the
  organization's credits pay; then the member's own refusal shape (D0005) with the limit and when it
  resets. An account with a verification pending gets the platform's veto (D0006). Ledger:
  `business_ai_sessions`, `business_ai_weeks`, `business_ai_turns`, `business_ai_wallets` (+ entries).
- **Credits, as the platform sells them**: packs in US dollars (`business_ai_credit_packs`: Starter
  2 500 / $5, Growth 10 000 / $18, Scale 30 000 / $49, edited by Business administrators). By bank
  transfer (`HC-XXXXXX-<complete name>-<UTC moment[location]>` reference, approved in Administração › Panfilo.ai) or by card when the purpose
  `business_credits` is in `payment_settings.card_purposes` (the same routes as plans; the return lands
  on `/panfilo`; `payment_apply_session` → `business_credit_record_purchase`; a full refund or a dispute
  takes back what is still in the wallet, unless staff refunded with "keep"). Buying is for
  `billing.manage` in a verified organization with a plan.
- **Who may use it**: permission `panfilo.use` — every role but MEMBER. What it reads follows the
  role: `business_panfilo_context` (one call per turn, also the access check) gives the
  organization, the plan, the team in numbers and, per role and product switch, hiring, shop and
  relocation aggregates — never an e-mail, a tax ID or a person's details.
- **Tools** (`worker/business/panfilo/tools.ts`, run as the member through the same database
  functions as the pages): sales overview and products (HIMMIH BUY), jobs with counts by stage,
  HIMMIH Talent's discoverable profiles (the model gets professional facts and the profile's link —
  no name, photo, company or city), relocation figures (no employee names), HIMMIH Ads accounts
  (with ids), and three changes proposed on a card and run only when the member confirms
  (`POST /api/biz/panfilo/tool`, a token bound to the member, the organization and the exact
  arguments): a job DRAFT, a shop product DRAFT, and an Ads campaign DRAFT on a linked account
  (`business_ads_save_campaign_draft`, creatives via `business_ads_save_creative` + `/api/biz/panfilo/media`,
  attach/submit bridges — never published or charged without a confirmation card; the team can also finish creatives in
  Ads). It never ranks, scores or decides about a person; documents are drafts for a lawyer.
- **Target groups and country strategies** (`20261106160200_himmih_business_audience.sql`, not
  applied): the tool `get_audience_insights` (offered whatever products are on) reads a daily
  snapshot — how many members show on their own profile a destination country, the country they are
  in and travel interests, and how many discoverable Professional Profiles target a country, with
  their main skills and languages. **Only groups of 20 or more are ever stored, and every figure is
  rounded down to tens**; never `journey_profiles`, never a person. The job `business-audience-daily`
  (03:36 UTC, a free minute) does nothing while the switch is off; a Business administrator can make
  the snapshot now (Administração › Panfilo.ai, at most once an hour, audited). Campaigns Panfilo.ai
  proposes on HIMMIH point to HIMMIH Ads (`/ads`). The Privacy page says so (2026-11-06).
- **Light**: the page is a lazy chunk; a turn reads one context RPC and offers only the tools of the
  products that are on (plus the audience figures); at most 3 tool rounds; the audience is one small
  indexed read of a snapshot made once a day; no new Worker binding.
- **Tests**: `supabase/tests/business_panfilo_authorization.sql` and `business_audience_authorization.sql` (in `run_business_db_tests.sh`),
  `worker/business/panfilo/panfilo.test.ts`, `worker/business/business.test.ts` (routes, credits
  checkout), `worker/business/billing.test.ts` (credits webhook), `src/business/panfilo/PanfiloPage.test.tsx`,
  `src/components/ai/panfiloChatRule.test.ts`, the dictionaries and server-message catalogues.

## 5. Production steps — each needs explicit approval

1. Apply, in order: `20261004200000_himmih_business_core.sql` (no existing table is altered
   except `user_roles.business_role`, a nullable column), `20261004210000_himmih_business_talent.sql`
   (also removes client write policies from the empty legacy `public.jobs`),
   `20261004220000_himmih_business_talent_retire_legacy_jobs.sql` (redefines search,
   recommendation and sitemap functions; drops `public.jobs` — dry-run on a Supabase preview
   branch first), `20261004230000_himmih_business_talent_profile.sql`, then
   `20261005200000_himmih_business_ads_partners.sql`, `20261005210000_himmih_business_talent_discovery.sql`
   `20261005220000_himmih_business_talent_profile_styles.sql` (widens two check constraints) and
   `20261005230000_himmih_business_talent_profile_styles_15.sql` (narrows the style list to the
   15 offered plus the 3 earlier layouts) and
   `20261005240000_himmih_business_talent_profile_styles_african_names.sql` (renames the African
   ids) and `20261005250000_himmih_business_talent_profile_styles_ten_african.sql` (ten African
   styles within the 15); existing rows stay valid.
   Then `20261005260000_himmih_business_review_policies.sql` (adds tables/functions and four
   policies, all off except organizations per account = 5; changes no row).
2. Deploy Worker and Pages.
3. Add `business.immitrip.com` as a custom domain of the Pages project `immi7`.
4. Create the zone rewrite: `node scripts/business-entry-rewrite.mjs --apply`
   (rollback: `--remove`).
5. Grant `user_roles.business_role` to the staff who will test.
6. Only then, flags — one at a time.

Rollback: flags off (instant kill switch, enforced in the database); remove the rewrite rule; the
Worker routes are inert without the database functions.

## 6. Next phases

2. ~~HIMMIH Talent (internal ATS, no external apply URLs), retirement of the legacy `jobs` table, Professional Profile.~~ Done in code.
3. Ads integration (`ad_accounts.organization_id`, owners on both sides) and "Promote with Ads".
4. Partners V1.
5. Billing summaries, performance and accessibility review, final engineering report.
