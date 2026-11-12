# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.14** |
| **Name** | Home assemble parallelism 8 (OOM-free headroom) |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.13**: unique-token soaks still ~50% HOME_BUSY at 1k VUs with max=3. Raise to 8 in-flight + 600ms wait while keeping the OOM-free 800 pool.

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
