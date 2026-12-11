# Capacity phases — 2026-11-11

Order: GitHub tip first, then always deploy Workers + Pages from that tip (`AGENTS.md` / version-sync).

## Phase 0 — Admin Utilizadores (done locally; ship with this tip)

- **Root cause:** staff `profiles_private` `SELECT *` + exact `COUNT` over ~780k rows (load-ramp included) timed out → “Não foi possível carregar o painel.”
- **Fix:** migration `20261111153000_console_list_people.sql` (partial index + `console_list_people` RPC, excludes `load-ramp-%@himmih.internal`).
- **Client:** `fetchConsolePeople` prefers the RPC; `AdminPage` Utilizadores / Negócios paginate (25/page), debounce search, never bulk-load the roster.
- **Verify:** open `/admin` → Utilizadores loads in seconds; search/status work; load-ramp emails absent.

## Phase 1 — Browse hot path (Worker)

Already on in `wrangler.worker.jsonc`: `HOME_AGGREGATOR=on`, `SHORTS_EDGE=on`, `ENGAGEMENT_PIPELINE=on`, `AUTH_REMOTE_CHECK=shared`; `SUPABASE_URL` uses the project primary endpoint.

TTL policy (`worker/cache/ttl.ts`):

| Key | Value | Intent |
|---|---|---|
| `FEED_PAGE` | 180s | Concurrent Home scrolls share one Postgres page longer |
| `HOME_SIDEBAR` | 3 min | Shared sidebar under concurrent Home opens |
| `PLAYBACK_FACT` | ≤60s | Unchanged (takedown window) |

## Phase 2 — Async / read-path hardening

- Engagement writes stay on the queue (`ENGAGEMENT_PIPELINE`); do not reintroduce sync like/comment storms on the request path.
- Worker read requests remain HTTP GETs but currently go to the project primary; Read Replicas are not in use (`docs/runbooks/read-replicas.md`).
- Admin analytics Geral: estimated `COUNT` + capped samples — never full-table profile pulls.

## Phase 3 — Measure gates (soak)

Use multi-colo soak (`scripts/soak/orchestrate.mjs`, service binding) — laptop→immitrip.com hits Bot Fight/1015.

| Gate | Target | Notes |
|---|---|---|
| Browse 1k concurrent | Mostly 2xx; p95 acceptable | Baseline before scale |
| Browse 10k | Error/429 rate tracked | Expect pressure; fix hot path before raising VUs |
| Browse “100k” | Delivered VUs must equal plan | Queue `max_concurrency` + JWT pool size were previous false ceilings |
| Admin Utilizadores | Always interactive | RPC + hide load-ramp |

Do **not** grow Auth users past the current load-ramp ceiling (~779k) unless product asks.

## Ship checklist

1. Commit + PR/merge this tip (migration + `consoleLists` + AdminPage + TTL).
2. `cf:deploy` / Worker soak as needed + `pages:deploy`.
3. Confirm live Worker/Pages SHA matches git tip; confirm Utilizadores on production.
