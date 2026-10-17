# Runbook — the staff console (admin dashboard + employee panel)

What it is: the HIMMIH admin dashboard and the employee panel ("painel de funcionários") moved off
immitrip.com onto their own unpublished hostname, served by their own Worker, behind Cloudflare
Access. The public site carries none of their code and names no way to them.

Code: `src/console/` (entry, sign-in, the gate), `console.html`, `vite.console.config.ts` →
`dist-console`; `worker/console/` (the console's Worker: `index.ts`, Access token check `access.ts`,
console link `link.ts`, headers `headers.ts`), `wrangler.console.jsonc`; the sign-in route
`/api/auth/console-signin` in `worker/auth/gateway.ts`; `src/lib/publicSite.ts`.
Operations: `scripts/console-setup.mjs`. Rules: `scripts/console-isolation.mjs` (run by the security
gate and after every public and console build).
Tests: `worker/console/*.test.ts`, `worker/auth/gateway.test.ts`, `src/console/consoleStage.test.ts`,
`scripts/console-isolation.test.mjs`, `scripts/console-setup.test.mjs`.

## Topology

```
staff browser
 └─ https://‹console host›/        one random 20-character label under immitrip.com
     ├─ TLS: the zone's *.immitrip.com certificate — the name has NO certificate of its own,
     │       so it is in no Certificate Transparency log (every Pages/Workers custom domain is)
     ├─ Cloudflare Access app "HIMMIH": staff allowlist (from the database), one-time PIN by e-mail,
     │       8 h sessions, HttpOnly + binding cookie, hidden from the App Launcher,
     │       optional independent MFA: Face ID / Touch ID / Windows Hello / security key
     └─ Worker route ‹console host›/*  →  himmih-console (worker/console/index.ts), runs FIRST for every byte
         ├─ verifies the Access token itself: RS256 pinned, iss, aud, exp/nbf/iat, type "app", a person
         ├─ /api/auth/console-signin → immigration (service binding), with a console link
         │       (HMAC-SHA256, 60 s, bound to method + path + host + the Access e-mail)
         ├─ /api/*, /media/*, /private/*, … → immigration, RE-ADDRESSED to https://immitrip.com
         ├─ /api/realtime/connect → immigration-realtime
         └─ everything else → dist-console (no Service Worker, no third-party origin)
```

DNS: `AAAA ‹console host› 100::`, proxied (originless). Created LAST, after Access and the Worker.

## The layers, and what each one stops

| # | Layer | Stops |
|---|---|---|
| 1 | Unpublished name: random label (~2^103), no certificate of its own, not in git, not in any build, never printed by the scripts | scanners, Certificate Transparency watchers, anyone reading the public bundle or the repository |
| 2 | Cloudflare Access at the edge: allowlist built from the database, e-mail one-time PIN, 8 h; optional passkey/security-key MFA | everyone who is not a staff member holding their own inbox (and device) — before a single byte of the app is served |
| 3 | The console Worker re-verifies the Access token on every request, answers only on its own name, has no workers.dev or preview URL | a misconfiguration: a route or host added by mistake, the Access app deleted, a policy widened to "everyone" |
| 4 | Sign-in only through the console link, for the e-mail Access identified, with the platform's lockouts (4 free failures, then 30 s → 30 min) | credential stuffing, signing into another account from the console |
| 5 | TOTP required before any console screen: set up on the first visit, asked on every sign-in | a stolen or guessed password |
| 6 | Database authorization: `is_admin()`, `worker_has_permission()`, RLS, SECURITY DEFINER RPCs | everything that reaches the API — it is the final word for every action |
| 7 | Browser hardening: CSP with no third-party origin, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'`, session kept per tab (sessionStorage), no URL-borne sessions, no persisted query cache, 30-minute idle sign-out, `Clear-Site-Data` on sign-out | token theft from disk, cross-site leaks of the name, clickjacking, a forgotten open tab |
| 8 | The public site has no admin or employee route, menu entry or chunk (`/admin`, `/employee` → Home) | attackers reverse-engineering immitrip.com |

### What this does NOT cover (be honest about it)

- **Direct calls to Supabase with a staff account's credentials.** Supabase's API is public
  (`himmih.supabase.co`); layers 1–5 protect the console, not that API. A stolen staff password plus
  session would still reach `is_admin()`-gated RPCs directly. Layer 5 makes the password alone
  useless *in the console*; **Phase 2** below makes it useless everywhere.
- **The owner's everyday immitrip.com session still carries admin powers** (the database decides by
  account, not by site). An XSS on immitrip.com could use them. Phase 3 below would bind staff
  powers to console sessions; it changes how the owner works and is the owner's decision.
- **HIMMIH Business and Ads keep their staff screens** on business.immitrip.com/ads.immitrip.com
  (separate products, own SSO, own sessions). Not moved.

## Where the name lives — and where it may never appear

- **Lives in:** `.env.console-secrets` at the repository root (gitignored by `.env*`; or wherever
  `CONSOLE_SECRETS_FILE` points), and in Cloudflare: the DNS record, the Access application, the
  Worker route, and the console Worker's `CONSOLE_HOST` secret.
- **Never in:** git (any file, tests and docs included), a build, a chat, an e-mail, a screenshot, a
  bug report, a terminal transcript. `scripts/console-setup.mjs` masks it as `‹console host›` in
  everything it prints, wrangler's output included.
- **Enforced by** `scripts/console-isolation.mjs`: no unpublished single-label `*.immitrip.com` name
  outside tests; on any machine with the secrets file, not even in tests, docs or build output.
- **To give it to a new staff member:** say it or show it on a screen. Do not send it by WhatsApp,
  Telegram or e-mail — link previews make the provider fetch it, and chats are backed up.
- **Keep the bookmark, not the history:** the staff member bookmarks it on their own browser.

## Go-live (first time). The order is the security design.

0. **Owner, once, in the Cloudflare dashboard** (organization settings — the setup token has no
   permission for them):
   - Zero Trust → Settings → Authentication → Login methods → **Add new → One-time PIN**.
   - Recommended: Zero Trust → Access controls → Access settings → **Allow multi-factor
     authentication**: Biometrics + Security key, authentication duration 8 h. Then use
     `apply --edge-mfa`. Each staff member enrols once at
     `https://lucky-waterfall-d595.cloudflareaccess.com/AddMfaDevice`.
1. `node scripts/console-setup.mjs init` — a new name and link secret in the secrets file.
2. `node scripts/console-setup.mjs staff` — read the allowlist (admins, financial staff, active workers).
3. `node scripts/console-setup.mjs plan`, then `apply` — Access policy + application first, then
   `CONSOLE_LINK_SECRET` on the main Worker. The DNS record waits.
4. The main Worker with the console sign-in route (`npm run cf:deploy`, or the release in progress).
5. `npm run console:deploy` — gate, console build, isolation check, then the console Worker on its
   route with its four secrets (from a temporary file that is deleted at once).
6. `node scripts/console-setup.mjs apply` again — now the DNS record is created.
7. `node scripts/console-setup.mjs verify` — DNS through 1.1.1.1, the certificate is the wildcard,
   every path answers only with the Access login, a forged Access header changes nothing.
8. First sign-in by the owner (below). Only once it works:
9. The public site without the admin (`npm run pages:deploy`; its post-build check refuses a build
   that carries console code or the name).

Never open the address before step 6 has run: a resolver that was asked before the record existed
keeps answering "does not exist" for up to 30 minutes (this PC's mobile-hotspot resolver does).

## First sign-in

1. `node scripts/console-setup.mjs copy-url` → paste it into the browser and bookmark it.
2. Cloudflare's page: type the staff e-mail; Cloudflare e-mails a 6-digit code. (With edge MFA: the
   device prompt — Face ID / Touch ID / Windows Hello / key.)
3. The console: the e-mail is fixed (the one Access verified); type the password.
4. First time only: set up the authenticator app (QR code) — Google Authenticator, Microsoft
   Authenticator or 1Password. Every later sign-in asks for its 6-digit code.
5. The dashboard (`/`) or the employee panel (`/employee`). **"Terminar sessão"** ends the console
   session, wipes the console's storage and ends the Access session. 30 minutes without input signs
   out on its own; closing the tab ends the session too.

## Releasing a change to an admin or employee screen

`AdminPage`, the `Admin*.tsx` components, `WorkerHomeTab`, `EmployeeDashboardPage` and `Stories` are
built ONLY into `dist-console` — a `pages:deploy` does not update them. Any release that touches them
(or a migration they read) also needs `npm run console:deploy`, run on the machine that holds
`.env.console-secrets`, after the Worker and Pages steps: migration → Worker → Pages → console.

## Adding or removing a staff member

**The owner owns the Access list (since 2026-10-17).** In the Cloudflare dashboard: Zero Trust →
Access controls → Policies → "himmih-console staff" → Include → Emails: add or delete the e-mail
(the same as the HIMMIH account's) and save — it applies at once. `apply` never removes an e-mail
already in that list; it only adds admitted staff that are missing. To remove someone: delete the
e-mail there AND deactivate them in the dashboard (the database refuses them at once).

- Add the worker in the dashboard (Financeiro → Colaboradores), then
  `node scripts/console-setup.mjs apply` — the Access allowlist follows the database.
- The owner can narrow it: `node scripts/console-setup.mjs allow <e-mail>[,<e-mail>…]` stores
  `ACCESS_ALLOWLIST` in the secrets file (staff e-mails only; never wider than the database). Since
  2026-10-16 it holds only the owner's e-mail: the three worker accounts used addresses their
  holders may not control, and Access would e-mail its codes to whoever owns those inboxes. With an
  allowlist, a new staff member needs BOTH the dashboard and `allow` (with every e-mail to keep),
  then `apply`.
- Remove: deactivate them in the dashboard (the database refuses them at once), then `apply` (Access
  stops admitting them). Their open console session ends at the next request the database refuses,
  and Access ends theirs within 8 h at most — revoke it in Zero Trust → Users to end it now.

## Rotating the link secret

1. `wrangler secret put CONSOLE_LINK_SECRET_PREVIOUS --config wrangler.worker.jsonc` ← the OLD value.
2. Put a new value in the secrets file (`CONSOLE_LINK_SECRET`), then
   `wrangler secret put CONSOLE_LINK_SECRET --config wrangler.worker.jsonc` ← the new value
   (stdin, no trailing newline — the script's apply does this for a missing secret).
3. `npm run console:deploy` (the console Worker signs with the new value).
4. `wrangler secret delete CONSOLE_LINK_SECRET_PREVIOUS --config wrangler.worker.jsonc`.

## Moving to a new name (if the name ever leaks)

`CONSOLE_SECRETS_FILE=<new file> node scripts/console-setup.mjs init`, then steps 3–7 above with the
new file, then `rollback --yes` with the OLD file (DNS first, so the old name stops resolving at
once), then replace the old file with the new one.

## Rollback

`node scripts/console-setup.mjs rollback` (dry run) and `rollback --yes`: the DNS record first (the
name stops resolving), then the console Worker and its route, then the Access application and
policy. The secrets file stays. Bringing `/admin` back to immitrip.com is a code revert plus
`pages:deploy` — the staff panels are no longer part of the public build.

## Phase 2 — the database requires the second factor (next step, NOT applied)

Trigger: every account the allowlist admits has a verified TOTP factor (the console enforces
enrolment, so this follows the staff's first sign-ins):

```sql
select count(*) filter (where not exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified'))
from auth.users u where lower(u.email) in (<the staff list>);   -- must be 0
```

Design: staff powers require `auth.jwt() ->> 'aal' = 'aal2'` — `worker_has_permission()`,
`worker_is_active()`, `fin_my_rank()` and the HIMMIH admin check. **Trap:** HIMMIH Business and Ads
mint their own sessions by magic link (`worker/sso/core.ts` `mintSeparateSession`), which are AAL1,
and `business_*`/`ads_*` staff checks call `is_admin()`. Requiring aal2 inside `is_admin()` would
silently strip the owner's Business and Ads staff powers — those checks must move to a role-only
predicate first. Rehearse inside a transaction that is rolled back, as `authenticated`, with the live
suites (AGENTS.md).

Phase 3 (owner's decision): staff powers only in sessions opened through the console (a registry of
console session ids written by the gateway), so neither an immitrip.com session nor a stolen token
from it carries them.
