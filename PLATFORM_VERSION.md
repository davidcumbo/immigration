# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.17** |
| **Name** | Home lite shared cursor (no per-VU session KV) |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.16**: home-only soak reached **25k saudável** (2xx≥0.99, p50&lt;1s, Auth clean) but 50k–100k stayed ~1.4s p50. Lite path now uses a fixed shared session id and the isolate shell for scroll — no per-viewer `storeSession` under saturation.

## 1.0.17 contents

- Lite cursor `s = HOME_LITE_SESSION_ID` — scroll from isolate memo, zero lite session KV writes
- Keeps 1.0.16 immediate-lite + warm-shell overflow + 800 pool

## 1.0.16 contents

- Full assemble: no wait when at capacity → immediate lite
- Lite cap 128; warm-shell overflow without slot
- Deferred lite session KV (superseded by 1.0.17 shared cursor)

## 1.0.15 contents

- `assembleHomePageLite` cold shared shell → 2xx instead of HOME_BUSY
