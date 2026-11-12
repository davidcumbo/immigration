# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.19** |
| **Name** | Home page-0 lite-first (p50 under multi-k) |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.18**: home-only soak on 1.0.17/18 still **25k saudável**; 50k–100k ~99% 2xx but p50 ~1.2s because cold opens kept taking slow full assemble slots. Page-0 and shared-lite cursors now go **lite first**; skip SHA etag on lite.

## 1.0.19 contents

- Cold `/api/home/page` (no cursor) + `HOME_LITE_SESSION_ID` scroll → lite-first
- Full personalized assemble reserved for real per-viewer session cursors
- Lite responses use a cheap etag (no SHA-256 on the hot path)
- Keeps 1.0.18 Payment Element + 1.0.17 shared lite cursor + 800 pool

## 1.0.18 contents

- In-app Payment Element for credit packs (HIMMIH + Business)
- Keeps 1.0.17 home lite shared cursor

## 1.0.17 contents

- Lite cursor `s = HOME_LITE_SESSION_ID` — scroll from isolate memo, zero lite session KV writes

## 1.0.16–1.0.7

- See git history / prior PLATFORM_VERSION entries on main
