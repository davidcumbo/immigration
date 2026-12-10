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

Each pack = keyword router + `SPECIALIST_PROMPT_PACK` focus text + preferred **existing** tool names
(`SPECIALIST_TOOL_FOCUS` / `filterToolsForSpecialist`). See `src/lib/panfiloSpecialists.ts`
and the Python mirror `apps/ai/app/core/specialists.py` (wired into `assistant_model.system_prompt`
when the member message is present).

| Id | Label |
|---|---|
| `migration` | MigrationAgent |
| `travel` | TravelAgent |
| `solo_traveler` | SoloTravelerAgent |
| `group_travel` | GroupTravelAgent |
| `safety` | SafetyAgent |
| `document` | DocumentAgent |
| `job` | JobAgent |
| `integration` | IntegrationAgent |

## Flag

Worker var `PANFILO_SPECIALISTS` (also read by apps/ai via the same env name):

| Value | Effect |
|---|---|
| `off` | No specialist; prompts byte-compatible with pre-R0 (kill-switch) |
| `job,document` | Only those packs may activate |
| `all` / `on` (**production**) | All eight packs eligible |

## Rollout

| Step | Scope |
|---|---|
| **R0** | Module + packs + flag + Worker panel + apps/ai focus hook + golden identity; shippable with `off` |
| **R1** (this tip) | `PANFILO_SPECIALISTS=all` — every pack may keyword-activate; façades unchanged |
| R2+ | Telemetry / tighter tool allowlists if needed; keep `off` as kill-switch |

## Non-negotiables

- No new browser `supabase.from` / `rpc`
- No LangGraph in Workers / DOs
- HITL / confirmation cards never skipped
- No invented flights, visas, prices, or gov APIs
- `PANFILO_RUNTIME` stays on
