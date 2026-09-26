# Platform Security

## Security inheritance contract

Security is a default platform behavior, not an optional feature of individual pages.
Every new form, API route, database table, rich-text renderer, link, and upload must
keep the following boundaries:

1. Native text inputs inherit client-side normalization and length limits from
   `installTextInputSecurity`. Use `data-text-limit` only to choose a stricter limit.
2. API handlers must authenticate before protected work, rate-limit expensive actions,
   and read JSON through a bounded parser. The Worker must use `readBoundedJson`;
   direct `request.json()` is rejected by the security gate.
3. User text is normalized with `normalizeUserText`. AI payloads use
   `sanitizeAiContents` and `sanitizeAiSystemInstruction`.
4. Rich HTML is rendered only after `sanitizeHtml` or
   `sanitizeHtmlWithPublicIds`. Adding a new `dangerouslySetInnerHTML` location is
   blocked until the rendering boundary is reviewed and tested.
5. User-controlled links use the helpers in `src/lib/safeUrl.ts`. Direct
   `window.open`, executable URL schemes, credential-bearing URLs, and unsafe
   dynamic anchors are blocked.
6. Uploads keep authentication, per-user quotas, MIME allowlists, byte limits, and
   file-signature verification. Browser MIME declarations are never trusted alone.
7. New public Supabase tables start with RLS enabled and no implicit client access.
   Their migrations must add explicit least-privilege policies before use.
8. New or altered public text columns automatically receive the database text/link
   validator. Client validation is usability only; PostgreSQL remains the authority.
9. Security headers must retain a restrictive CSP, HSTS, anti-framing, no-sniff,
   and referrer controls. New external origins require a narrow, documented CSP change.

## HIMMIH Ads (ads.immitrip.com)

Ads is a separate product surface on the same Worker, Pages project and Supabase project.
Its boundaries are part of this contract and are enforced by the security gate:

- The surface is decided only from the routed URL, never from `Host`/`X-Forwarded-Host`.
  On the Ads host only `/api/ads/*`, public GET data and `/media/*` reach the backend.
- The Ads session is its own Supabase session in an encrypted, host-only
  `__Host-himmih_ads` cookie (`HttpOnly; Secure; SameSite=Strict`). Never widen any
  cookie to `Domain=.immitrip.com`, and never give `src/ads` a Supabase client.
- Every Ads write needs the exact Ads `Origin` plus a session-bound CSRF token. No route
  emits CORS headers.
- The Worker reaches the database only through `ADS_RPC_ALLOWLIST` with the user's own
  token. The Ads service-role helper is limited to `ADS_SERVICE_RPCS`.
- Money moves only through `ads_ledger_post()`: integer cents, append-only entries,
  idempotency keys, row locks. Payment never approves an ad.

Run `supabase/tests/run_ads_db_tests.sh` against a disposable `*_test` database after
changing any Ads migration. Architecture and rollout: `docs/himmih-ads.md`.

## Required verification

Run `npm run security:check` before committing. Pull requests and pushes to `main`
also run the security gate, dependency audit, TypeScript checks, tests, and production
build. Build and deploy scripts invoke the security gate automatically.

Any exception must be narrow, documented beside the code, backed by a regression test,
and added to the gate only after review. Never weaken a global rule just to make one
feature pass.

No control can guarantee that software is permanently invulnerable. Keep dependencies
updated, rotate exposed credentials, review Supabase policies, and monitor Cloudflare
and database audit logs.
