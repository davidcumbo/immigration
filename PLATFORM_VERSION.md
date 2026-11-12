# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.18** |
| **Name** | In-app Payment Element (HIMMIH + Business credits) |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.17**: credit packs stay inside HIMMIH / HIMMIH Business via HandyPay PaymentIntent + Stripe Payment Element (`pass_fees_to_customer: false`). Subscriptions and Ads deposits keep hosted Checkout. Webhook endpoint must include `payment_intent.*`. Keeps 1.0.17 home lite shared cursor + 1.0.16 overflow.

## 1.0.18 contents

- Worker: `credit_pack` + `business_credits` open embedded PaymentIntents; `ai_plan` / `ad_deposit` / `business_plan` stay hosted
- UI: `PaymentElementModal` (social) + Business Panfilo credits Element; CSP allows Stripe.js Connect hosts
- Migration `20261112160000_payment_element_embedded.sql` (open rows may carry `provider_payment_intent`)
- Keeps 1.0.17 lite shared cursor + 1.0.16 immediate-lite / warm-shell + 800 pool OOM ceiling

## 1.0.17 contents

- Lite cursor `s = HOME_LITE_SESSION_ID` — scroll from isolate memo, zero lite session KV writes
- Keeps 1.0.16 immediate-lite + warm-shell overflow + 800 pool

## 1.0.16 contents

- Full assemble: no wait when at capacity → immediate lite
- Lite cap 128; warm-shell overflow without slot
- Deferred lite session KV (superseded by 1.0.17 shared cursor)

## 1.0.15 contents

- `assembleHomePageLite` cold shared shell → 2xx instead of HOME_BUSY

## 1.0.14–1.0.7

- See git history / prior PLATFORM_VERSION entries on main

## Baseline 1.0.0 (2026-11-10)

First version of the entire platform. See git tag / release notes on GitHub.
