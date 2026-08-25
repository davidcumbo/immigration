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
