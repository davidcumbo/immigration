# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.12** |
| **Name** | Home assemble concurrency + 800 pool |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.11**: soak `52d1bfe5` still ~52k OOM with Auth clean and overlay failures cut. Cap concurrent `assembleHomePage` per isolate at 2 (cheap 503 vs OOM) and shrink the shared pool load to 800/60/40 with KV key `n800`.

## 1.0.12 contents

- `HOME_ASSEMBLE_MAX_IN_FLIGHT=2` — excess Home page builds return 503 `HOME_BUSY`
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
