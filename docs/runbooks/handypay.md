# Runbook — HandyPay card payments (go-live, sandbox contract run, stuck payments, rollback)

What it is: the member chooses between two ways to pay for AI credit packs, AI plans and (later)
HIMMIH Ads deposits. **Card** goes through HandyPay (hosted checkout; HandyPay uses Stripe as its
payment processor): faster, and the account updates by itself once HandyPay confirms the payment.
**Manual bank transfer** is the flow that already existed and is unchanged: the confirmation may
take up to 3 days. Card is dark until the owner opens it: deploying the code changes nothing for any
member. Services payments are parked (owner decision) and are not part of this runbook.

Code: `worker/billing/handypay/` (the provider client, signature check, event parser),
`worker/billing/payments/` (checkout, webhook, confirm, sweeper, refunds), `src/lib/trustedCheckout.ts`
(the hosts a browser may be sent to), `src/lib/paymentContract.ts` (the wire contract). Database:
`payment_settings`, `payment_checkouts`, `payment_events`, `payment_refunds` and the `payment_*`
functions (migration `20261106120000_payments_core.sql`; the Ads one is `20261106120100_...`; the
contract one that drops the Stripe objects is `20261106120200_...`). Rollback SQL:
`docs/runbooks/payments-rollback.sql`. Tools: `scripts/handypay-register-endpoint.mjs`,
`scripts/handypay-smoke.mjs`, `scripts/handypay-capture.mjs`. Report template for the sandbox run:
`docs/runbooks/handypay-contract-report.md`.

Secrets, all Worker secrets of `immigration` (names only, never in `vars`, never in `src/`, never
in a migration): `HIMMIH_PAY` (the HandyPay API key; the mode is read from its prefix),
`HIMMIH_PAY_WEBHOOK_SECRET` (the endpoint's signing secret) and, only while a secret is being
rotated, `HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS`. The Worker secret is write-only: no agent can or may
read the key, and **no agent, test or script run by an agent ever uses the live key**. The tests use
the fake HandyPay (`worker/billing/handypay/testkit.ts`). The live key is typed or pasted by a
person, once, into a prompt that does not echo.

Windows PowerShell rules for every step below: no here-strings that contain a key, no key in a
command line (PSReadLine history is plaintext), no key in an environment variable you echo.

## 1. Owner prerequisites and go-live gates

Nothing opens before all of these hold.

1. HandyPay confirms in writing that the business category is accepted (AI credits and plans; the
   immigration-platform context) and that a prepaid Ads balance is accepted (otherwise `ad_deposit`
   never enters `card_purposes`). The question describes the WHOLE business (the specialist marketplace,
   some of them lawyers; the AI assessment; Ads for sensitive sectors such as immigration, financial
   services and housing), asks the numeric per-payment, daily and monthly limits, the hold and reserve
   policy (HandyPay's terms allow funds held for up to 180 days), the payout schedule and whether the fee
   is kept on a refund, and the answer is kept in writing as the evidence of G1. The owner accepts,
   knowing it, that HandyPay may suspend the account without notice and hold funds; the manual transfer
   stays as the fallback.
2. HandyPay confirms in writing that the merchant account settles USD for one-time AND recurring
   payments, and states the processing limits.
3. The merchant entity, country and payout currency are known (`LEGAL_ENTITY` is null today);
   `scripts/handypay-smoke.mjs account` shows `chargesEnabled=true` (with a test key; the live
   account is read by the owner in the HandyPay dashboard).
4. The owner's USD price table (a data step, step 4 of section 4; nothing changes for members until it).
5. A security code for the key `card_payments` set once by an admin
   (`admin_set_security_code('card_payments', <code>)` from the console).
6. A named person reads the staff notifications and the console panel during the first week.
7. A HandyPay TEST key (`hp_test_`), a test webhook endpoint and the engineer who runs the smoke on a
   local machine (section 5). Without them the first real payment is the discovery vehicle for the
   webhook shape, and gates G4 and G5 cannot be proven beforehand.
8. The owner's machine and the gitignored `.env.console-secrets` for `npm run console:deploy` (the
   staff panel and the pack form live in the console build).
9. A way to register the webhook endpoint: the HandyPay dashboard if it has a webhooks page, or the
   reviewed `scripts/handypay-register-endpoint.mjs` on a machine where the live key can be pasted once.
10. **The refund, withdrawal, cancellation and dispute policy is approved by the owner** (gate G9). The
    Terms today only say that the member's statutory rights remain. A ready-to-approve draft in four
    languages is in the owner's notes (`LEGAL-DRAFT-refund-policy.md`); nobody publishes a policy the
    owner has not read. It is written into the Terms with the rest of the legal text (step 10a).
11. **The seller is named** (gate G10): company name, registered office, registration number and
    governing law are filled into `src/content/legal/entity.ts` (`LEGAL_ENTITY` is null today, so the
    Terms name no seller). A card payment appears on the member's statement under the merchant's name,
    and a dispute asks who the merchant is.
12. The accountant's answer on tax for the card sales (which regime, whether the prices include tax,
    who issues the receipt: the checkout sends no `customer_email`, so the receipt that reaches the
    member is whatever HandyPay's page sends). One sentence of the Terms says it.
13. HandyPay's data-protection terms: where it is established, whether it acts as a processor or as its
    own controller for the card data, and which transfer mechanism covers members in the EU, the UK and
    Brazil. The Privacy transfer paragraph is checked against the answer before step 10a, with the
    lawyer's review.
14. The text of the two member announcements, in four languages: the USD catalogue (step 4a) and the new
    Terms and Privacy (step 10a). The Terms promise "reasonable advance notice" of significant changes.

Gates, each a recorded yes / no in the pull request or in the log of this runbook:

| Gate | Condition | Needed before |
|---|---|---|
| G1 | HandyPay accepted the business in writing (prerequisite 1) | any registration of the endpoint |
| G2 | USD settlement confirmed for one-time and recurring (prerequisite 2) | any `ai_plan` item; any card sale |
| G3 | the webhook path is reachable from outside (the probe of step 2) AND the first real delivery of the admin test payment ended `done` (step 6) | `mode = admin` results count; `mode = on` |
| G4 | a member can cancel a card subscription without staff (step 8) | enabling any `ai_plan` item for members |
| G5 | refund and dispute events resolve to our checkout (probes P8 and P9 of the sandbox run, or the live admin refund) | `mode = on` for any purpose; `ad_deposit` in `card_purposes` |
| G6 | the person of prerequisite 6 is named | `mode = on` |
| G7 | the legal text is live (step 10a) with its member announcement, and the legal review of the unchanged parts is done | `mode = on` |
| G8 | the CI job `payments-db` is green on the release commit | `card_mode` leaving `off` |
| G9 | the owner approved the refund, withdrawal, cancellation and dispute wording (prerequisite 10); it is published in the Terms at step 10a | approval: `card_mode` leaving `off`; published: `mode = on` |
| G10 | the seller is named in `entity.ts` and shown in the Terms (prerequisite 11) | `card_mode` leaving `off`; published: `mode = on` |

## 2. Pre-flight (read-only; nothing changes)

1. Names of the Worker secrets only:
   ```sh
   npx wrangler secret list --config wrangler.worker.jsonc
   ```
   `HIMMIH_PAY` present; `SUPABASE_SERVICE_ROLE_KEY` present (the webhook claim, the attach and the
   sweeper need it: without it every claim fails and the endpoint would be deactivated); **no
   `STRIPE_*`** (delete any that exists before the first migration); `HIMMIH_PAY_WEBHOOK_SECRET` absent.
2. In the Supabase SQL editor (read only):
   ```sql
   select code, stripe_price_id from public.ai_plans;
   select count(*) from public.ai_stripe_checkouts;
   select count(*) from public.ai_billing_events;
   select count(*) from public.ai_credit_purchases;
   select count(*) from public.ad_payments;
   ```
   All `stripe_price_id` null and every count 0.
3. The highest applied migration is still the one the files assume. On 2026-11-06 it is
   `20261105150000` (the native app's `push_announce_notification_privileges`) and the three card
   files start at `20261106120000`, so they sort above it:
   ```sh
   ls supabase/migrations
   ```
   ```sql
   select max(version) from supabase_migrations.schema_migrations;
   ```
   If another session applied a later one, renumber the new files (`git mv`, then every reference:
   `git grep -n -E "<old number>"` must find nothing).

   The release also carries a fourth, unrelated file, `20261106110000_account_exit_guard.sql` (the
   owner's rule of 2026-11-06: a specialist with a confirmed service still to perform cannot delete or
   deactivate the account). It sorts between the native app's last file and the card ones and is NOT
   dark: it takes effect for specialists the moment it is applied. Its rehearsal is
   `supabase/tests/account_exit_guard_live.mjs` and its drift check is
   `tools/drift-check-exit-guard.mjs` (notes folder): it redefines `account_delete_self` and
   `worker_manage_user`, so re-pull both live definitions just before applying.
4. Drift check of every replaced function: compare `pg_get_functiondef` of production with the body
   the migration replaces, at authoring time and again just before applying.
5. The gates, one at a time:
   ```sh
   npm run security:check
   npm run lint:worker
   npm run lint
   npm run build
   npx vitest run
   ```
   plus the PGlite runners (relocation, ads, business), `supabase/tests/payments_live_rollback.mjs` and
   `supabase/tests/payments_account_deletion_live.mjs` (both read `.mcp.json` and run inside
   `BEGIN ... ROLLBACK`; the second applies the core migration in the transaction and deletes a real member's account with
   the native app's `account_delete_self`, to prove the card records survive it without a link to the person).

## 3. Deploy order and what each pair of versions tolerates

Order, each step its own go:

0. The specialist exit guard, `20261106110000_account_exit_guard.sql` (section 2.3), applied first after its
   own rehearsal (`account_exit_guard_live.mjs`). Unlike everything below it is not dark.
1. The first migration, `20261106120000_payments_core.sql`, applied after a rehearsal inside
   `BEGIN ... ROLLBACK` against production, and after the live suites.
2. The Worker with the Stripe handlers deleted (built from `release/hp-s1`, section 3a):
   ```sh
   npm run cf:deploy
   ```
3. Pages with the new screens (this runs the security gate):
   ```sh
   npm run pages:deploy
   ```
4. The console (the staff panel and the new pack form):
   ```sh
   npm run console:deploy
   ```
5. Verify "nothing changed" (step 0 of section 4).
6. Later, per slice: the legal text (step 10a of section 4) before `mode = on`; the Ads
   slice (`20261106120100_...`, Worker, Pages, console); the Ads USD accounts when approved.
7. After one soak release with the Worker, Pages AND console all on the new code (check the deployed
   console version), the contract migration `20261106120200_...` and the regenerated
   `database.types.ts`. It is not reversible and is applied last.

| Pair | Safe? |
|---|---|
| migration + old Worker + old Pages | yes (additive; the manual functions behave the same for every state that exists) |
| migration + new Worker + old Pages | yes (same route paths and the `card_unavailable` contract; the old Pages shows no card button) |
| new Worker without the migration | **no: never** |
| new Worker + new Pages + migration, all switches off | the target dark state |
| Ads migration + old Worker | yes (the old Worker's Ads deposit answers 503 before touching the changed functions) |
| contract migration + old Pages or old console (the admin form writes `stripe_price_id`) | **no**: only after Worker, Pages AND console are new |
| new Pages + old Worker | the new client's methods call 404s; it treats that as card closed and shows today's screen |

## 3a. The first slice is built from release/hp-s1: the legal text stays out, and how it comes back

**Published 2026-11-18, by the owner, while card stays closed.** Terms, Privacy and Cookies name HandyPay (which uses Stripe) in five languages. Do not strip that text to make `legal-release-check.mjs dark` pass: dark mode fails on this source on purpose. Card opening is still step 12. The seller's name, office, registration number and governing law are empty until they are typed in Admin → Geral → Vendedor. Until then the Terms name no company and keep the generic governing-law sentence.

Why. `cf:deploy` and `pages:deploy` both run `vite build && build:seo`, and the Terms, Privacy and
Cookies pages are built from `src/content/legal/**` (Portuguese prerendered into `dist/*.html`, the other
three languages inside the JavaScript chunks; the Worker serves the same `dist`, and the sitemap reads the
same dates). The card paragraphs name HandyPay and Stripe and say "you can pay by card", which is false
while card is closed. So the text has to be absent from the SOURCE of the dark release; choosing the other
deploy command would not avoid it.

The dark release is the branch `release/hp-s1`: `feat/hp-int` plus ONE commit whose subject starts with
`Release S1: o texto legal fica de fora`, which restores `terms.ts`, `privacy.ts`, `cookies.ts`, `dates.ts`
and `content.test.ts` (the only legal-only files) to their `origin/main` state. It is merged into `main`
WITH that commit, so no other session can publish the text by accident. The restore is to `origin/main` AS IT IS
WHEN THE RELEASE IS CUT: on 2026-11-06 that is `2d003968` (the native app), whose Privacy page already carries the
sentence on deleting the account (Settings > Account > Delete account, dated 2026-11-05). The restore keeps that
sentence, so the dark release publishes no legal text at all: `git diff origin/main -- src/content` is empty. If `main`
moves again, re-cut the branch (merge `origin/main` into `feat/hp-int`, resolve, start `release/hp-s1` from it, repeat
the restore commit). Before each of `cf:deploy` and `pages:deploy`, after the build and before the upload:

```sh
node scripts/legal-release-check.mjs dark
```

It prints `ok` or names the page or chunk that leaked (exit 1 = stop). The same by hand: `grep -c HandyPay
dist/terms.html dist/privacy.html dist/cookies.html` prints 0 for each; the `<time datetime>` of the Terms,
Privacy and Cookies pages are the dates `main` has today: 2026-10-29, 2026-11-05 (the deletion sentence) and
2026-10-23.

Bringing the text back (step 10a), from a clean worktree off the then-current `origin/main`:

1. `git revert --no-edit <sha>`, where `<sha>` is `git log --grep "Release S1: o texto legal fica de fora" --format=%H -1`.
   If `main` moved and the revert conflicts, apply the same text from the patch kept with the owner's
   notes (`legal-go-live.patch`, the difference between the release's five files and `feat/hp-int`'s,
   made on 2026-11-06 against `origin/main` `2d003968`; it keeps the deletion sentence): `git apply --3way
   legal-go-live.patch`. `git apply --check legal-go-live.patch` on a clean checkout of the release says
   whether it still applies; if it does not, regenerate it with `git diff <release> <feat/hp-int> -- <the five files>`.
2. In `src/content/legal/dates.ts` set `TERMS_UPDATED`, `PRIVACY_UPDATED` and `COOKIES_UPDATED` to the UTC
   day of the deploy (`[DateTime]::UtcNow.ToString('yyyy-MM-dd')`). They are plain strings, so a later
   rebuild never moves them; a past date would state a false "last updated". If the deploy slips past
   midnight UTC, edit again.
3. Add the texts the owner approved since (prerequisites 10 to 13: refund policy, seller, tax sentence,
   transfer wording) with the four-language parity tests that already exist. The Ads paragraph names no
   payment method; the sentence that names HandyPay for Ads deposits goes out as its own dated change at
   step 11, never earlier.
4. `npx vitest run src/content src/components/legal scripts/legal-release-check.test.mjs`.
5. Build, then `node scripts/legal-release-check.mjs live` (the three pages name HandyPay, the chunks carry
   the processor text in all four languages, the three dates are today). Exit 0 or no upload.
6. `pages:deploy` and `cf:deploy` FROM THE SAME COMMIT, then `curl.exe https://immitrip.com/sitemap.xml`:
   the `lastmod` of /terms, /privacy and /cookies is today; /accessibility is still 2026-10-23.
7. Send the member announcement of prerequisite 14.

To take the text down again: revert the step-10a commit and redeploy both, with the same dated rule.

## 4. Activation (each step its own go)

0. **Verify dark.** `GET /api/billing/methods?purpose=ai_plan` returns `card.open=false`. The Credits
   page, the pack grid (with the one deliberate text change, `buyCreditsDescManual`) and Ads Billing
   are as designed. A manual request, the support chat, the claim, the fulfil and the activate still
   work: run the manual live suite once more. The only differences staff see: the Credits overview title
   "Card sales", the "Card payments" tab in the console and the attention card on the admin home (hidden
   until something needs attention). The Terms, Privacy and Cookies pages name HandyPay (published 2026-11-18). Do not run `legal-release-check.mjs dark` against this source, and do not remove that text to make the dark check pass. Card stays closed until step 12.
1. **Register the webhook endpoint** with the live key (the owner or an engineer; the key is never
   typed into a shared log), only after the Worker with the webhook handler is live and the secret can
   be stored in the same sitting, or deliveries meet a 404. Preferred:
   ```sh
   npx tsx scripts/handypay-register-endpoint.mjs --url https://immitrip.com/api/credits/webhook --live
   ```
   The key is read from stdin without echo; a live key needs `--live` AND the word `LIVE` typed at
   the prompt; the returned signing secret is piped straight into
   `wrangler secret put HIMMIH_PAY_WEBHOOK_SECRET --config wrangler.worker.jsonc` through the child
   process's stdin; only the endpoint id and the secret's LENGTH are printed (if the Worker refuses
   the secret the endpoint is deleted again). Check what exists:
   ```sh
   npx tsx scripts/handypay-register-endpoint.mjs --check --live
   ```
   `--check` prints id, url, isActive, consecutiveFailures and events, and nothing else. The events
   are `REQUIRED_WEBHOOK_EVENTS` (the twelve of the foundation). Alternative: create the endpoint in
   the HandyPay dashboard, then store its secret by hand:
   ```sh
   npx wrangler secret put HIMMIH_PAY_WEBHOOK_SECRET --config wrangler.worker.jsonc
   ```
2. **Edge probe.** An unsigned POST from OUTSIDE Cloudflare must return the Worker's own JSON, not an
   HTML challenge or a block page:
   ```sh
   curl.exe -i -X POST https://immitrip.com/api/credits/webhook -H "Content-Type: application/json" -d "{}"
   ```
   Expected: `401` and `{"error":"Invalid signature."}`. Record the result. The live zone rules cannot
   be verified from a checkout, and the confirm-on-return path can complete a payment without any
   webhook, so only this probe and step 6 prove the webhook path.
3. **Health.** Within 15 minutes the sweeper's poll writes `payment_provider_state` (`ok`,
   `webhook_active = true`); the console panel shows it. If it shows `webhook_missing` or
   `webhook_inactive`, fix that before continuing (section 7, item 5). `webhook_failing` means HandyPay
   counted 3 to 9 failed deliveries in a row: the counter only falls after a SUCCESSFUL delivery (section
   7, item 5).
4. **USD data step** with the owner's price table: a backup table is written first, the reviewer
   reads the output, then commit. Skipped for items already priced in USD. The numbers are the
   owner's business decision; nobody invents prices.
4a. **Announce the USD catalogue to ALL members** (the prices move for every member, also those who will
   never pay by card; a manual subscriber renews at the new USD price), in four languages, with the
   text of prerequisite 14, **before the data step takes effect for renewals** (14 days earlier is the
   owner's suggestion). Staff honour the prices quoted before the announcement.
5. **Currency and items** (the legal text is NOT released here: step 10a). In the console (security code
   each time): pin the currency to `{usd}`; purposes `credit_pack, ai_plan` (never `ad_deposit` here);
   enable the smallest pack the owner allows and one plan. Only admins can pay while the mode is `admin`.
6. **Mode `admin`.** An admin buys that pack by card with the live key and sees: the redirect to a
   host on the allowlist (if it is refused, the error names the real host: add it to
   `TRUSTED_CHECKOUT_HOSTS` in a reviewed change, redeploy the Worker then Pages), the payment, the
   return to `/credits` with the processing state and then the success toast. The checkout is
   `completed`, the wallet has the credits, and **`payment_events` shows the first real delivery for
   this payment with status `done`** (gate G3). Capture the first real shapes:
   `payment_admin_state()` returns the fingerprints of the first deliveries (paths and types, never a
   value); commit them as fixtures to the foundation's testkit and close the open question about the
   shape of the event data.
7. **Refund through the pipeline.** Console, Refund (full, with the code and `claw_back_unspent`):
   the reservation, then `POST /refunds` by `session_id`; `reversed_minor = amount_minor`, the row
   `refunded`, the credits taken back. The HandyPay dashboard shows the refund; the `charge.refunded`
   event arrives later and is a no-op or is flagged as already reversed.
8. **Plan.** The admin buys the monthly plan (US$14.99, fee about US$1.13), checks the activation,
   then **cancels the renewal from the Credits page as a member** (`POST /api/billing/cancel`, then
   `customer.subscription.updated`, `cancel_at_period_end` true): this is gate G4. Then staff cancel
   the row (outbox, then the HandyPay cancel) and refund. Capture the subscription event shapes. If
   the sandbox probes P5 to P7 ran, set `renewal_confirm_hours` from their result.
9. **Real-device matrix.** iOS standalone PWA, iOS Safari, Android installed PWA, Android Chrome and
   one in-app browser: for each, where the hosted page opened, whether the return landed signed in on
   `/credits` and whether Back resumed the confirmation. Record what was observed. The Ads return
   (`SameSite=Strict`) is added when the Ads USD slice exists.
10. **Disputes and matching** (gate G5). The sandbox probes P8 and P9 show that a refund and a dispute
    resolve to our checkout; if they do not, packs above a stated value and `ad_deposit` stay out.
10a. **Legal text** — published 2026-11-18 while card stays closed (owner request). The Terms, Privacy and Cookies pages name HandyPay. Gates G9 and G10 (refund wording the owner approved as a timetable, and a named seller) are still open: the published refund text keeps statutory rights and support, and the seller fields in Admin → Geral stay empty until filled. Do not revert the pages to satisfy the dark check. Card opening remains step 12.
11. **Ads** (only with prerequisite 1, G5 and the Ads USD slice): a USD Ads account, the minimum
    deposit, the same checks, then `ad_deposit` into `card_purposes`, and the Terms sentence that names
    HandyPay for Ads deposits as its own dated change (the text of 10a names no method for Ads). The Ads bank transfer is switched
    on separately by the owner (`billing.manual_deposits_enabled`) when the bank-details process is ready.
12. **Mode `on`** for the purposes that passed, one purpose at a time, with the owner's explicit
    approval each time and gates G1 to G10 all yes.

## 5. Sandbox contract run (an engineer, a local machine, a TEST key)

Purpose: settle what HandyPay does not document (the shape of the webhook `data`, session lifetime,
the vocabularies of `status` and `payment_status`, renewal timing, how refund and dispute events point
back to a session) with an `hp_test_` key, before and after the live steps, without touching the
Worker or the database. It is not part of CI and it is **never run by an agent**. The scripts are run
with `npx tsx`, because the foundation they import is TypeScript.

Put the TEST key in the environment without echo and without history, and remove it afterwards:

```powershell
$secure = Read-Host "HandyPay TEST key" -AsSecureString
$env:HANDYPAY_TEST_KEY = [System.Net.NetworkCredential]::new('', $secure).Password
# ... run the commands below ...
Remove-Item Env:HANDYPAY_TEST_KEY
```

The smoke reads `HANDYPAY_TEST_KEY` only, never an argument, never prints it, and **refuses any key
that does not start with `hp_test_`** before it loads anything. It sends at most 60 requests per run.
Its output is a shape report: key paths with value types, hostnames, id prefixes with lengths and
character classes, and the values seen for `status` and `payment_status`. No value, no URL, no
e-mail, no bank field. Help, with no key and no network:

```sh
node scripts/handypay-smoke.mjs --help
```

1. Account (mode, country, chargesEnabled, payoutsEnabled, detailsSubmitted; nothing else):
   ```sh
   npx tsx scripts/handypay-smoke.mjs account
   ```
2. The default contract probes (a one-time US$1.00 session and its read-back, a daily subscription
   session, the endpoint list):
   ```sh
   npx tsx scripts/handypay-smoke.mjs contract
   ```
   To pay the sessions you need their ids and pay URLs. Those are values, not shapes, so they appear
   only with `--show-values`, under a banner that says they never go into the committed report:
   ```sh
   npx tsx scripts/handypay-smoke.mjs contract --show-values
   ```
   Open each pay URL in a browser and pay with `4242 4242 4242 4242`, any future expiry, any CVC.
   Read the address bar of the page you land on: does `session_id=` hold a `cs_` id, or the literal
   `{CHECKOUT_SESSION_ID}`? Write down which.
3. Receive the webhook. Start a tunnel of your own choice to a local port, then register the tunnel URL
   as a TEST endpoint (the signing secret is shown once, under the banner, because the capture server
   needs it):
   ```sh
   npx tsx scripts/handypay-smoke.mjs contract --register-endpoint https://<your-tunnel-host>/ --show-values
   ```
   Put that secret in `HANDYPAY_TEST_WEBHOOK_SECRET` the same way as the key above, then:
   ```sh
   npx tsx scripts/handypay-capture.mjs --port 8787
   ```
   The capture server listens on 127.0.0.1 only, verifies `X-HandyPay-Signature` with the foundation's
   `verifyHandyPaySignature`, prints for each delivery the time, the header NAMES, the event type and
   the shape fingerprint (paths and value types), stores nothing and answers 200. A delivery whose
   signature does not verify is answered 401 and counted.
4. Read the sessions again after paying (the subscription too, once the session has one):
   ```sh
   npx tsx scripts/handypay-smoke.mjs contract --poll <cs_id>
   ```
   Probe P3, how long an unpaid session stays payable (one read every 30 minutes for up to 25 hours,
   51 requests, stopping when it leaves `open`):
   ```sh
   npx tsx scripts/handypay-smoke.mjs contract --poll <cs_id> --lifetime
   ```
5. Cancel and refund (both report the codes): `POST /subscriptions/{id}/cancel` with `at_period_end`
   true and then false, and `POST /refunds` by `session_id` twice, the second showing the
   already-refunded answer:
   ```sh
   npx tsx scripts/handypay-smoke.mjs contract --cancel <sub_id>
   npx tsx scripts/handypay-smoke.mjs contract --refund <cs_id>
   ```
6. Renewal (probes P5 to P7): create a daily subscription session and pay it with
   `4000 0000 0000 0341` (accepted now, declined on the next charge) while the capture server is
   running; write down, from the capture output, when each event arrives and the status words in
   between:
   ```sh
   npx tsx scripts/handypay-smoke.mjs contract --renewal --show-values
   ```
7. Disputes and matching (probes P8 and P9): create a one-time session and pay it with
   `4000 0000 0000 0259` (opens a dispute); pay another with `4242 4242 4242 4242` and refund it with
   `--refund`. In the capture output look for the path that links `charge.refunded` and
   `charge.dispute.created` back to the session: `metadata.order_id`, a `pi_` id, or neither:
   ```sh
   npx tsx scripts/handypay-smoke.mjs contract --disputes --show-values
   ```
8. Write the report into `docs/runbooks/handypay-contract-report.md` from the shape lines only
   (hostnames, prefixes, lengths, enumerations). Use it to update the foundation's fixtures, the host
   allowlist (`TRUSTED_CHECKOUT_HOSTS`), `reuse_minutes` and `renewal_confirm_hours`.

The sandbox cannot test our Worker end to end (there is no staging Worker, and a test key is refused
for non-admins in production); the Worker is covered by the test suites, and the live admin-only
steps of section 4 are the end-to-end proof.

## 6. Monitoring (staff notifications, no external paging)

First week, daily: the notifications (`payment_alert`) and the console panel (provider health in red
when `down`, the counts of `review`, `unknown` refunds, `failed` and unmatched deliveries, the
unusable-delivery counter, the age of the oldest paid-but-unconfirmed and oldest review row). After
each deploy, for two minutes, filtered on `payment_alert`:

```sh
npx wrangler tail --config wrangler.worker.jsonc --format json | Select-String payment_alert
```

Also watch 4xx and 5xx on the route `/api/credits/webhook` in the Analytics Engine, and the
`payment_budget_denied` lines in the same tail (`{"msg":"payment_budget_denied","lane":"confirm"}`, counts
only, one per denied request: change the filter to `Select-String payment_budget_denied`). A 429 from the Pages per-IP bucket on that route means a retry storm:
raise it with the owner, do not exempt the route by shape. The named person of prerequisite 6 owns
this; until then the owner reads the panel. Cost: with both secrets configured the sweeper makes about
1,150 REST calls and at most 96 HandyPay reads per day (a tick every 5 minutes, four database calls
each, a health read every third tick), plus HandyPay reads only for open or evidenced rows.

Staff notifications beyond the ones above: `health_stale` (the health poll has not written for 60
minutes), `endpoint_events_missing` (the endpoint does not listen to every required event: register it
again), `dispute_unmatched` (a dispute that matches no checkout) and a refund reservation that turned
`unknown` after five minutes (section 7, item 6). Limits worth knowing: each member gets 2 HandyPay reads
of the confirm lane and 3 attempts of the create lane per 5 minutes (the other polls are answered from our
own state, which the webhook and the sweeper keep fresh); the catalogue lists at most 50 active packs or
plans (the console flags it when more exist); the payment functions raise `PT400` (invalid) and `PT404`
(not found), never `PT001` or `PT002`, which belong to the manual refusals.

## 7. Stuck-payment procedure for staff

1. Console, Card payments: find the row by member, date and the summary (pack credits, plan, Ads account).
2. `open` and the member says they paid: **Re-check** asks HandyPay once (`POST /api/billing/admin/recheck`).
   If it says paid, the row completes; if it says unpaid, the member did not finish paying.
3. `review`: read `review_reason`. `amount_mismatch` and `currency_mismatch`: compare in the HandyPay
   dashboard. `duplicate_subscription`, `manual_overlap` and `duplicate_payment`: the NEW provider
   subscription is already cancelled; refund the duplicate from the panel (the refund works on `review`
   rows and needs the security code). When the payment is right and only our quote was wrong, deliver by
   hand with the existing manual tools and press Resolve with a note (the row becomes `closed`).
4. `completed` but the member sees nothing: check `ai_credit_purchases`, the wallet and
   `ai_subscriptions`; ask the member to reload; the Credits page re-reads after the return.
5. Health `down` or `webhook_inactive`: HandyPay has no way to reactivate an endpoint. Create a new one
   with the registration script (section 4, step 1), which writes the new signing secret OVER
   `HIMMIH_PAY_WEBHOOK_SECRET`. Worker secrets are write-only, so the old value cannot be read back or
   kept as `_PREVIOUS`: deliveries still signed by the old endpoint fail until it is deleted, so delete it
   in the HandyPay dashboard right after the script ends. Only a rotation where the owner still holds the
   old value (for instance from a password manager) can use the previous secret while both endpoints exist:
   ```sh
   npx wrangler secret put HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS --config wrangler.worker.jsonc
   ```
   Then wait for the next health poll and **delete the previous secret the same day** (the panel warns
   after 7 days: a leaked old secret keeps authenticating forged events until it is removed):
   ```sh
   npx wrangler secret delete HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS --config wrangler.worker.jsonc
   ```
   Health `webhook_failing` (HandyPay counted 3 to 9 failed deliveries in a row): card is closed for the
   public, and nobody can buy, so the counter does not fall. In mode `admin` an administrator may still
   make one small payment: its successful delivery resets the counter. Otherwise register a new endpoint.
6. Refund `unknown`: open the HandyPay dashboard, find the refund of that payment, then **Reconcile**
   as `succeeded` with the real amount, or `rejected`; until then no further refund is possible on that checkout.
7. Dispute: the hold is already applied (plan cancelled, Ads account suspended and campaigns paused,
   pack flagged). Gather the evidence in the HandyPay dashboard before its due date. When the outcome
   is known, lift the hold with the existing manual tools (`ai_admin_activate_subscription`,
   `ads_admin_set_account_level`) and press Resolve. A refund or dispute done in the HandyPay dashboard
   appears as a review row `reversal_signal`: reconcile and Resolve.
8. "Superseded by card" with a transfer already sent: return the transfer by the bank rail and tell the
   member in the support chat.
9. Unmatched deliveries (panel, Deliveries): the ids are shown; link one to a checkout by hand only after
   reading the HandyPay dashboard.
10. Double payment: refund the duplicate from the panel.
11. A member pressed "Cancel at period end" and was told to try again (HandyPay was down or over its
    budget at that moment, and the request is not queued): cancel the row from the console (it goes through
    the outbox, which the sweeper retries) and tell the member in the support chat. Until the member's own
    cancellation is queued too, this is the safety net of gate G4.
12. **Before deactivating, banning or closing an account**, open Card payments in the console and cancel
    the member's card subscription (and refund per the approved policy). Deleting the profile enqueues the
    HandyPay cancel by itself; deactivating or banning does not, and HandyPay would bill the next period.

## 8. Rollback

Instant and complete for members: console, mode `off`, or the emergency statement the owner can run
from the Supabase SQL editor as `service_role`:

```sql
update public.payment_settings set card_mode = 'off';
```

Creation is refused within one request, the UI shows today's screens, and open checkouts still
complete through the webhook and the confirm. Per purpose or per item: the same panel.

Code rollback ORDER:

1. Mode `off`.
2. Wait for the open checkouts to settle (panel).
3. **Delete the HandyPay endpoint** (`DELETE /v1/webhook-endpoints/{id}`; in the HandyPay dashboard,
   because the registration script only deletes an endpoint it created itself) BEFORE the Worker goes back: the previous
   Worker has the Stripe verifier on `/api/credits/webhook`, so every HandyPay delivery would fail and
   silently deactivate the endpoint.
4. Redeploy the previous Worker (compatible with the first migration).
5. Re-register the endpoint after the next forward deploy (section 4, step 1).

Full decommission: mode `off`, settle, delete the endpoint, then delete the two secrets:

```sh
npx wrangler secret delete HIMMIH_PAY_WEBHOOK_SECRET --config wrangler.worker.jsonc
npx wrangler secret delete HIMMIH_PAY --config wrangler.worker.jsonc
```

**Never delete the secrets while the endpoint exists** (the route would answer 404 and HandyPay would
count failures).

The legal text (step 10a) is rolled back on its own: revert its commit and redeploy Pages and the Worker
(section 3a).

Database: `docs/runbooks/payments-rollback.sql` STARTS with a guard that raises if any
`payment_checkouts` row is `livemode` or in a status other than `failed` or `expired`, or any
`payment_refunds` or `payment_subscription_periods` row exists: after the first real payment, "mode
off" is the only rollback, because the script would delete the only record that links a HandyPay
payment to a credit. On a database that never took a payment it drops the new objects and restores
the three manual function bodies. A separate "disable" block keeps the tables and sets the mode off.
The contract migration is not reversible by that script and is applied last for that reason.
