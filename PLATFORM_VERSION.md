# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.17** |
| **Name** | In-app Payment Element (HIMMIH + Business credits) |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.16**: credit packs stay inside HIMMIH / HIMMIH Business via HandyPay PaymentIntent + Stripe Payment Element (`pass_fees_to_customer: false`). Subscriptions and Ads deposits keep hosted Checkout. Webhook endpoint must include `payment_intent.*`. Keeps 1.0.16 home lite/overflow behaviour.

## 1.0.17 contents

- Worker: `credit_pack` + `business_credits` open embedded PaymentIntents; `ai_plan` / `ad_deposit` / `business_plan` stay hosted
- UI: `PaymentElementModal` (social) + Business Panfilo credits Element; CSP allows Stripe.js Connect hosts
- Migration `20261112160000_payment_element_embedded.sql` (open rows may carry `provider_payment_intent`)
- Keeps 1.0.16 home lite immediate + warm-shell overflow + 800 pool OOM ceiling

## 1.0.16 contents

- Full assemble: no wait when at capacity → immediate lite (p50 floor removed)
- Lite cap 128; warm-shell overflow without slot when memo is fresh
- Lite `storeSession` via waitUntil / fire-and-forget
- Keeps 1.0.15 cold shared shell + 800 pool OOM ceiling

## 1.0.15 contents

- `assembleHomePageLite`: isolate-memoized cold rank + page-0 hydrate; no overlay/vector/Shorts-mint RPCs
- Full slot miss → lite slot → 200; only dual saturation returns HOME_BUSY
- Keeps 1.0.14 full assemble cap (8) + 800 pool OOM ceiling

## 1.0.14 contents

- `HOME_ASSEMBLE_MAX_IN_FLIGHT=8` + wait queue
- Keeps 1.0.12 OOM ceiling (800 pool)

## 1.0.13–1.0.7

- See git history / prior PLATFORM_VERSION entries on main

## Baseline 1.0.0 (2026-11-10)

First version of the entire platform. See git tag / release notes on GitHub.
