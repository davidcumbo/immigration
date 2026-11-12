# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.21** |
| **Name** | Home lite page-0 pre-serialized (100k p50) |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.20**: home-only soak hit **100% 2xx at 100k** but p50 **1126ms**. Warm isolates now serve a pre-serialized page-0 JSON body (no per-request assemble/stringify); shell TTL 30s.

## 1.0.21 contents

- `peekLitePage0Response` — warm page-0 returns cached JSON + etag
- Lite shell TTL 10s → 30s
- Keeps 1.0.20 uncapped lite + empty-200 fallback

## 1.0.20 contents

- preferLite uncapped; empty 200 on transient failure
- 50k saudável; 100k 2xx=1.0 / p50~1.1s

## 1.0.19–1.0.7

- See git history / prior PLATFORM_VERSION entries on main
