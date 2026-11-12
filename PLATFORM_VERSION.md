# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.15** |
| **Name** | Home lite shell under saturation (2xx not HOME_BUSY) |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.14**: home-only unique-token soak showed ~5.6% 2xx at 1k VUs — almost all HOME_BUSY. When full assemble slots are saturated, serve a cold shared-shell page (2xx, `X-Home-Degraded: lite`) instead of 503.

## 1.0.15 contents

- `assembleHomePageLite`: isolate-memoized cold rank + page-0 hydrate; no overlay/vector/Shorts-mint RPCs
- Full slot miss → lite slot (64 / 200ms) → 200; only dual saturation returns HOME_BUSY
- Keeps 1.0.14 full assemble cap (8 / 600ms) + 800 pool OOM ceiling

## 1.0.14 contents

- `HOME_ASSEMBLE_MAX_IN_FLIGHT=8` + `HOME_ASSEMBLE_WAIT_MS=600`
- Keeps 1.0.12 OOM ceiling (800 pool) + wait-queue

## 1.0.13 contents

- Slot wait before HOME_BUSY (was max 3 / 400ms)
- Keeps 1.0.12 800 pool + concurrency ceiling (OOM-free)

## 1.0.12 contents

- `HOME_ASSEMBLE_MAX_IN_FLIGHT` concurrency ceiling (was 2)
- `POOL_SIZES` posts/stories/shorts → 800/60/40; cache key `n800`
- Keeps 1.0.11 overlay degrade + 1.0.10 JWKS KV

## 1.0.11 contents

- `viewerOverlay` RPC/parse failure → degraded lists with vector excluded/suppressed authors
- Overlay author set limited to ranked stories strip
- Keeps 1.0.10 JWKS KV + local auth without digest cache

## 1.0.10 contents

- JWKS mirrored to `auth:jwks:es256:v1` in CACHE_KV (6h)
- `AUTH_REMOTE_CHECK=local`: no SHA-256 digest authCache
- Keeps 1.0.9 2k→800 pool path + sticky JWKS + no Auth on unknown

## 1.0.9 contents

- Pool cap + sticky JWKS + no Auth fallback on unknown
- KV/colo pool key bust for oversized entries

## 1.0.8 contents

- Isolate memo, session/candidate cuts, digest auth cache, cold viewer fail-open

## 1.0.7 contents

- `AUTH_REMOTE_CHECK=local` + KV denylist
