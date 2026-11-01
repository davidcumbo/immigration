# HandyPay sandbox contract report

Template, **not yet filled**. It is written by the engineer who runs section 5 of
`docs/runbooks/handypay.md` with an `hp_test_` key, from the shape lines the smoke prints and the
fingerprints the capture server prints. Rules for what may be written here:

- Allowed: hostnames, id prefixes with their lengths and character classes, key paths with value
  types, the words seen for a status-like field, counts, durations, HTTP status codes and the
  vendor's error codes.
- Not allowed, ever: a key or secret, an id, a URL (a hostname is not a URL), an e-mail, a name, an
  amount that belongs to a person, a response body, a header value, anything from the
  `SANDBOX VALUES` banner of `--show-values`.

A cell left as `-` means the probe was not run. A cell that says `not observed` means it was run and
the thing did not happen.

## Run

| Field | Value |
|---|---|
| Date (UTC) | - |
| Engineer | - |
| Commit of the scripts | - |
| Key mode reported by `account` | - |
| Country, chargesEnabled, payoutsEnabled, detailsSubmitted | - |
| Requests used by each run (of 60) | - |

## Answers: key paths and types

One table per call. Copy the shape lines the smoke printed, one row per path.

### `POST /payment-sessions` (one-time) and `GET /payment-sessions/{id}`

| Path | Description (type, host, id shape, vocabulary word) |
|---|---|
| - | - |

### `POST /subscription-sessions` (daily)

| Path | Description |
|---|---|
| - | - |

### `GET /subscriptions/{id}`

| Path | Description |
|---|---|
| - | - |

### `GET /webhook-endpoints` and `POST /webhook-endpoints`

| Path | Description |
|---|---|
| - | - |

## Vocabulary seen

| Field | Values seen (and at which step) |
|---|---|
| `status` of a session | - |
| `payment_status` of a session | - |
| `status` of a subscription | - |
| `status` of a refund | - |
| `currency` | - |
| `interval` | - |

## Hostnames

| What | Hostname | In `TRUSTED_CHECKOUT_HOSTS`? |
|---|---|---|
| Hosted checkout page of a one-time session | - | - |
| Hosted checkout page of a subscription session | - | - |

## Ids

| Kind | Prefix | Length | Character classes |
|---|---|---|---|
| Checkout session | - | - | - |
| Subscription | - | - | - |
| Refund | - | - | - |
| Webhook endpoint | - | - | - |
| Payment intent, charge, dispute (from the capture output) | - | - | - |

## Probes

| Probe | Question | Result |
|---|---|---|
| Placeholder | After paying, does `session_id=` in the address bar hold a `cs_` id or the literal `{CHECKOUT_SESSION_ID}`? | - |
| P3 | How long does an unpaid session stay `open` (hours:minutes), and what is the first status word after that? Sets `reuse_minutes`. | - |
| P5 to P7 | After the first payment, when does the renewal arrive, which events, in which order, and with which status words when it is declined? Sets `renewal_confirm_hours`. | - |
| Cancel | Codes of `at_period_end` true and false; status words and `cancel_at_period_end` afterwards. | - |
| Refund | Code of the first refund by `session_id`; code of the second (already refunded); status word of the refund. | - |
| P8 | Does `charge.refunded` carry `metadata.order_id`, a `pi_` id, or neither, and does the session read-back carry that `pi_`? | - |
| P9 | The same question for `charge.dispute.created` and `charge.dispute.closed`. | - |

## Webhook deliveries (from the capture server)

| Event type | Header names seen | Shape fingerprint paths (`path:type`) |
|---|---|---|
| - | - | - |

Seconds from the payment to each delivery, per event type: `-`.

## What changes because of this run

| Item | Before | After |
|---|---|---|
| Fixtures in `worker/billing/handypay/testkit.ts` | assumed shapes | - |
| `TRUSTED_CHECKOUT_HOSTS` | `checkout.handypay.me`, `checkout.stripe.com`, `buy.stripe.com` | - |
| `payment_settings.reuse_minutes` | 30 | - |
| `payment_settings.renewal_confirm_hours` | 3 | - |
| Open questions closed | - | - |
