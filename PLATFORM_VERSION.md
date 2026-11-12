# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.16** |
| **Name** | Home lite immediate + warm-shell overflow |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.15**: home-only soak hit 100% 2xx at 1k but p50 ~1.4s (full-slot wait before lite) and ~40–50% 5xx above 25k. Fall to lite immediately when full slots are taken; serve warm memoized shell without a slot under dual saturation; defer lite session KV off the critical path.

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
