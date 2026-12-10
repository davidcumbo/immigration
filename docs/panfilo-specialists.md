# Panfilo additive specialists (Phase 3)

Extends [ADR 001](./adr/001-panfilo-agent-architecture.md) and [panfilo-agents.md](./panfilo-agents.md).
Does **not** replace Trip Agent, Business Agent, discovery, interview, or CV Worker tools.

## Product façades (unchanged)

| Façade | Surface |
|---|---|
| `trip_agent` | Case / runtime journey chat |
| `business_agent` | HIMMIH Business Panfilo |
| Worker `discovery` / panel | Painel de Viagem tools + confirmation cards |
| Worker `interview` | Interview simulation |
| Worker CV path | `isPanfiloCvAsk` → talent tools (never trip_agent blank Europass) |

## Specialist packs (internal)

`migration` · `travel` · `solo_traveler` · `group_travel` · `safety` · `document` · `job` · `integration`

Each pack = keyword router + optional system focus line + preferred **existing** tool names.
See `src/lib/panfiloSpecialists.ts`.

## Flag

Worker var `PANFILO_SPECIALISTS`:

| Value | Effect |
|---|---|
| `off` (default) | No specialist; prompts byte-compatible with pre-R0 |
| `job,document` | Only those packs may activate |
| `all` / `on` | All eight packs eligible |

## Rollout

| Step | Scope |
|---|---|
| **R0** (this) | Module + flag + panel focus hook + tests; default off |
| R1+ | Enable packs one-by-one behind CSV; golden regression required |

## Non-negotiables

- No new browser `supabase.from` / `rpc`
- No LangGraph in Workers / DOs
- HITL / confirmation cards never skipped
- No invented flights, visas, prices, or gov APIs
- `PANFILO_RUNTIME` stays on
