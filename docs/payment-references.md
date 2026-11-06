# Bank-transfer references — every product, one generator

Owner, 2026-11-06: *"Ponha a geração de referência de transferência, que já meteste no himmih business,
em todos sistema de transferência incluindo no himmih ads e himmih social"*. Every payment HIMMIH takes
by bank transfer now has a reference the payer writes on the transfer and HIMMIH finds the money by.

## The format and the prefixes

A product prefix and 8 characters, e.g. `HP-4F9A20C1` (the format HIMMIH Business introduced). The
prefix tells the finance team which queue to open:

| Prefix | What | Table | Confirmed in |
|---|---|---|---|
| `HB-` | HIMMIH Business plan | `business_plan_requests` | Business › Administração › Planos |
| `HC-` | HIMMIH Business Panfilo.ai credits | `business_credit_requests` | Business › Administração › Panfilo.ai |
| `HP-` | HIMMIH plan (Panfilo.ai) | `ai_subscription_requests` | immitrip.com › Admin › Créditos › subscription requests |
| `HK-` | HIMMIH credit pack (`HC-` was taken) | `ai_credit_purchase_requests` | immitrip.com › Admin › Créditos › pack requests |
| `HT-` | another payment HIMMIH asks for in the support conversation ("Pagar") | `payment_assistance_sessions` | immitrip.com › Finance › payments to confirm |
| `HA-` | HIMMIH Ads deposit | `ad_transfer_deposits` | ads.immitrip.com › Admin › Billing › Bank transfers |

## The registry (`20261106150000_payment_references.sql`)

`public.payment_references` holds every reference ever handed out, with the table it was for.
`payment_reference_new(prefix, source)` draws 8 random characters, claims the reference in the registry
(retrying a collision) and returns it; the prefix must match the table. The caller's transaction owns
the claim, so a request that fails takes its reference back with it. The registry and the generator
are internal: no client role reads, writes or calls them. A reference is therefore never handed out
twice, not even across products.

## Where each product uses it

- **HIMMIH** (`20261106150300_transfer_references_platform.sql`): a plan request carries an `HP-`
  reference and a pack request an `HK-` one; choosing again changes the waiting request and keeps its
  reference. Switching "Pagar" on in a support conversation draws an `HT-` reference (a new one each
  time it goes from off to on). The member sees the reference in the toast after asking, on the
  Credits page and at the top of "Pagar", where they choose which payment it is when they have
  several; "Já paguei" sends the chosen one (`fin_create_payment_claim(..., p_reference)`), checked to
  be one of the member's open references (`fin_payment_reference_open`). Staff see the reference in
  both request queues and in the payments to confirm, and search them by reference, name or e-mail.
  Requests already waiting, and "Pagar" sessions already on, got their reference when the migration ran.
- **HIMMIH Ads** (`20261106150100_himmih_ads_transfer_deposits.sql`): adding funds by bank transfer,
  behind the switch `billing.transfer_deposits` (OFF). The advertiser picks the amount within the
  card's bounds and gets an `HA-` request (one waiting per account, ten a day); they pay, send the
  proof in the support conversation on immitrip.com, and an Ads administrator confirms it
  (`ads_admin_review_transfer_deposit`) — the only path from a transfer to the balance, through
  `ads_ledger_post` keyed `transfer:<id>`. Rejecting needs a reason the advertiser reads. Card deposits
  are untouched.
- **HIMMIH Business** (`20261106150200_himmih_business_payment_references.sql`): the functions that
  create `HB-`/`HC-` requests are unchanged; a BEFORE INSERT trigger swaps the value they draw for one
  claimed in the registry, with the same prefix.

## Safety

- The three migrations that replace functions (`ads_billing_overview`, `ai_request_subscription`,
  `ai_request_credit_purchase`, `fin_set_payment_assistance`, `fin_create_payment_claim`) refuse to
  run over a definition someone changed since (md5 guard) and keep the previous definitions in
  `ads_rollback_20261106150100` / `fin_rollback_20261106150300`; each file's header says how to roll back.
- `fin_create_payment_claim` gains a trailing `p_reference` with a default, so a page still open from
  before the release keeps claiming; the old five-argument function is dropped, so no call is ambiguous.
- Every screen works without the migration: no reference is shown and nothing else changes.

## Tests

`supabase/tests/transfer_references.sql` (with `transfer_references_legacy_rows.sql` and
`payments_local_shim.sql`, in `run_platform_db_tests.sh`), `supabase/tests/ads_transfer_deposits.sql`
(in `run_ads_db_tests.sh`), the registry checks in `business_plans_authorization.sql` and
`business_panfilo_authorization.sql`, `worker/ads/ads.test.ts` (allowlist, rate budgets, messages),
`src/ads/pages/Billing.test.tsx`, `src/components/PaymentModal.test.tsx`,
`src/pages/CreditsPage.test.tsx` and `src/lib/paymentReferences.test.ts`.
