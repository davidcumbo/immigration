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
- Legacy `public.jobs`: closed for writes by this migration (it was empty). Still pending a
  separate, approved migration: repoint search projection, recommendations, sitemap and
  `saved_items.job_id` to Talent, then drop the table. Until then saving jobs is unavailable.
- Tests: `supabase/tests/business_talent_authorization.sql` (run by `run_business_db_tests.sh`),
  `worker/talentCv.test.ts`, `worker/business/business.test.ts` (CV route).

## 5. Production steps — each needs explicit approval

1. Apply `20261004200000_himmih_business_core.sql` (no existing table is altered except
   `user_roles.business_role`, a nullable column), then `20261004210000_himmih_business_talent.sql`
   (also removes client write policies from the empty legacy `public.jobs`).
2. Deploy Worker and Pages.
3. Add `business.immitrip.com` as a custom domain of the Pages project `immi7`.
4. Create the zone rewrite: `node scripts/business-entry-rewrite.mjs --apply`
   (rollback: `--remove`).
5. Grant `user_roles.business_role` to the staff who will test.
6. Only then, flags — one at a time.

Rollback: flags off (instant kill switch, enforced in the database); remove the rewrite rule; the
Worker routes are inert without the database functions.

## 6. Next phases

2. HIMMIH Talent (internal ATS, no external apply URLs) and retirement of the legacy `jobs` table.
3. Ads integration (`ad_accounts.organization_id`, owners on both sides) and "Promote with Ads".
4. Partners V1.
5. Billing summaries, performance and accessibility review, final engineering report.
