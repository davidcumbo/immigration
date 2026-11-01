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
functions (migration `20261101090000_payments_core.sql`; the Ads one is `20261101090100_...`; the
contract one that drops the Stripe objects is `20261101090200_...`). Rollback SQL:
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
   never enters `card_purposes`).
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

Gates, each a recorded yes / no in the pull request or in the log of this runbook:

| Gate | Condition | Needed before |
|---|---|---|
| G1 | HandyPay accepted the business in writing (prerequisite 1) | any registration of the endpoint |
| G2 | USD settlement confirmed for one-time and recurring (prerequisite 2) | any `ai_plan` item; any card sale |
| G3 | the webhook path is reachable from outside (the probe of step 2) AND the first real delivery of the admin test payment ended `done` (step 6) | `mode = admin` results count; `mode = on` |
| G4 | a member can cancel a card subscription without staff (step 8) | enabling any `ai_plan` item for members |
| G5 | refund and dispute events resolve to our checkout (probes P8 and P9 of the sandbox run, or the live admin refund) | `mode = on` for any purpose; `ad_deposit` in `card_purposes` |
| G6 | the person of prerequisite 6 is named | `mode = on` |
| G7 | the legal text is live (step 5) and the legal review of the unchanged parts is done | `mode = on` |
| G8 | the CI job `payments-db` is green on the release commit | `card_mode` leaving `off` |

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
3. The highest applied migration is still the one the files assume:
   ```sh
   ls supabase/migrations
   ```
   ```sql
   select max(version) from supabase_migrations.schema_migrations;
   ```
   If another session applied a later one, renumber the new files.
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
   plus both PGlite runners and `supabase/tests/payments_live_rollback.mjs` (it reads `.mcp.json`
   and runs inside `BEGIN ... ROLLBACK`).

## 3. Deploy order and what each pair of versions tolerates

Order, each step its own go:

1. The first migration, `20261101090000_payments_core.sql`, applied after a rehearsal inside
   `BEGIN ... ROLLBACK` against production, and after the live suites.
2. The Worker with the Stripe handlers deleted:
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
6. Later, per slice: the legal text (step 5 of section 4) before `card_mode` leaves `off`; the Ads
   slice (`20261101090100_...`, Worker, Pages, console); the Ads USD accounts when approved.
7. After one soak release with the Worker, Pages AND console all on the new code (check the deployed
   console version), the contract migration `20261101090200_...` and the regenerated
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

## 4. Activation (each step its own go)

0. **Verify dark.** `GET /api/billing/methods?purpose=ai_plan` returns `card.open=false`. The Credits
   page, the pack grid (with the one deliberate text change, `buyCreditsDescManual`) and Ads Billing
   are as designed. A manual request, the support chat, the claim, the fulfil and the activate still
   work: run the manual live suite once more.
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
   `webhook_inactive`, fix that before continuing (section 7, item 5).
4. **USD data step** with the owner's price table: a backup table is written first, the reviewer
   reads the output, then commit. Skipped for items already priced in USD. The numbers are the
   owner's business decision; nobody invents prices.
5. **Legal text release.** The Terms and Privacy text (card processed by HandyPay, which uses Stripe;
   four languages; `TERMS_UPDATED` and `PRIVACY_UPDATED` set to the day of this deploy in
   `src/content/legal/dates.ts`) is **NOT deployed with the first slice**. It goes out with its own
   Pages deploy at this step, before any member can pay:
   ```sh
   npm run pages:deploy
   ```
   The commit that changes `src/content/legal/**` is therefore merged into the release branch for
   this step and not before. Then, in the console (security code each time): pin the currency to
   `{usd}`; purposes `credit_pack, ai_plan` (never `ad_deposit` here); enable the smallest pack the
   owner allows and one plan.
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
11. **Ads** (only with prerequisite 1, G5 and the Ads USD slice): a USD Ads account, the minimum
    deposit, the same checks, then `ad_deposit` into `card_purposes`. The Ads bank transfer is switched
    on separately by the owner (`billing.manual_deposits_enabled`) when the bank-details process is ready.
12. **Mode `on`** for the purposes that passed, one purpose at a time, with the owner's explicit
    approval each time and gates G1 to G8 all yes.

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
npx wrangler tail --config wrangler.worker.jsonc --format json
```

Also watch 4xx and 5xx on the route `/api/credits/webhook` in the Analytics Engine, and the number of
`payment_budget_denied` lines. A 429 from the Pages per-IP bucket on that route means a retry storm:
raise it with the owner, do not exempt the route by shape. The named person of prerequisite 6 owns
this; until then the owner reads the panel. Cost: with both secrets configured the sweeper makes about
1,150 REST calls and at most 96 HandyPay reads per day (a tick every 5 minutes, four database calls
each, a health read every third tick), plus HandyPay reads only for open or evidenced rows.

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
   with the registration script (section 4, step 1), which stores the new secret as
   `HIMMIH_PAY_WEBHOOK_SECRET`. If you still hold the old secret, store it as
   `HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS` while both endpoints exist:
   ```sh
   npx wrangler secret put HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS --config wrangler.worker.jsonc
   ```
   Delete the old endpoint in the HandyPay dashboard, wait for the next health poll, **then delete the
   previous secret the same day** (the panel warns after 7 days: a leaked old secret keeps
   authenticating forged events until it is removed):
   ```sh
   npx wrangler secret delete HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS --config wrangler.worker.jsonc
   ```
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

Database: `docs/runbooks/payments-rollback.sql` STARTS with a guard that raises if any
`payment_checkouts` row is `livemode` or in a status other than `failed` or `expired`, or any
`payment_refunds` or `payment_subscription_periods` row exists: after the first real payment, "mode
off" is the only rollback, because the script would delete the only record that links a HandyPay
payment to a credit. On a database that never took a payment it drops the new objects and restores
the three manual function bodies. A separate "disable" block keeps the tables and sets the mode off.
The contract migration is not reversible by that script and is applied last for that reason.
