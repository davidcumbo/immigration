# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.25** |
| **Name** | Home lite shell is shared across isolates |
| **Declared** | 2026-11-13 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.24**: the 100k home step was **100% 2xx** but p50 **1534ms**. A cold isolate now reads the shell another isolate already built (colo, then KV) instead of ranking and hydrating again, and the first scroll pages come from those cards.

## 1.0.25 contents

- Shared lite shell in colo and KV (fresh 30s, usable 5 min)
- First 100 lite cards stay on the shell, so a scroll does not hydrate again

## 1.0.24 contents

- `usesEmbeddedElement` is off: HandyPay Checkout Sessions, not PaymentIntents
- Open hosted sessions are reused again
- Keeps 1.0.23 home lite stale-while-revalidate

## 1.0.23 contents

- Stale-while-revalidate lite shell (fresh 30s, usable 5 min)
- Lite shell hydrate defers colo/KV writes so the cold build returns the cards first

## 1.0.22 contents

- Embedded purposes drop a reused hosted session (`hosted_superseded`) and open Payment Element
- Keeps 1.0.21 home lite page-0 cache

## 1.0.21 contents

- `peekLitePage0Response` — warm page-0 returns cached JSON + etag
- Lite shell TTL 10s → 30s
- Keeps 1.0.20 uncapped lite + empty-200 fallback

## 1.0.20 contents

- preferLite uncapped; empty 200 on transient failure
- 50k saudável; 100k 2xx=1.0 / p50~1.1s

## 1.0.19–1.0.7

- See git history / prior PLATFORM_VERSION entries on main
