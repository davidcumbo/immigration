# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.20** |
| **Name** | Home page-0 lite uncapped (100k 2xx) |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.19**: home-only soak reached **50k saudável**; 100k dropped to 94% 2xx (HOME_BUSY on cold isolates). Page-0 / shared-lite now always uses the coalesced lite shell with no slot gate; hard failure returns empty 200 (`X-Home-Degraded: empty`) instead of 503.

## 1.0.20 contents

- preferLite path: no lite/full slot acquire; await coalesced shell
- Leaf failure on preferLite → empty 200 (not HOME_BUSY)
- Keeps 1.0.19 lite-first + 1.0.18 Payment Element + 800 pool

## 1.0.19 contents

- Cold page-0 + shared-lite cursor → lite-first
- Cheap lite etag

## 1.0.18–1.0.7

- See git history / prior PLATFORM_VERSION entries on main
