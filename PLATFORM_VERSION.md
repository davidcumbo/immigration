# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.22** |
| **Name** | In-app card checkout replaces leftover hosted sessions |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.21**: credit packs (HIMMIH and Business) no longer reuse an open hosted Checkout URL. That leftover session is closed and a PaymentIntent is opened inside the app. Plans and Ads deposits still reuse the hosted page.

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
