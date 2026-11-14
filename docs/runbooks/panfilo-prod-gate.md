# Panfilo production gate (owner, 2026-11-13)

**Rule (owner, 2026-11-14):** `PANFILO_RUNTIME` stays **on**. Do not flip it to `off` to “fix” chat — fix the queue → `immigration-panfilo` → `apps/ai` → case SSE path instead. Admin → Panfilo.ai shows live status.

## Must stay green in production

### Shared

1. `immigration-ai` `/healthz` → `graph=langgraph_postgres` (checkpointer ready).
2. Live Worker var `PANFILO_RUNTIME=on` and Admin → Panfilo.ai reports the 100k path healthy.

### HIMMIH Social (discovery / Painel)

3. Member message returns a streamed answer (not “não deu resposta”).
4. Existing Travel tools still work (profile, checklist, jobs search, specialists, quote requests, immigration sources).
5. Specialist “Panfilo update” event still explains an answer when a recipient replies.
6. Regulatory ask cites source / version / effective date / jurisdiction / confidence, or escalates (`unknown_source`).

### HIMMIH Business (`business.immitrip.com/panfilo`)

7. Org chat returns a streamed answer (not empty / “Envie de novo”).
8. Desk tools: list emigration cases, case desk, pending human approvals.
9. HITL: queue a draft / approval card; list pending approvals.
10. Commercial reads that already exist (orders / ads overview / jobs) still answer without inventing data.

### Runtime path only (when testing `PANFILO_RUNTIME=on`)

11. Turn returns `202` + case stream; tokens / final `agent_response` arrive.
12. Queue consumer `immigration-panfilo` does not emit `agent_error` for a normal ask.
13. Every tool used in 4–10 is available on `apps/ai` (or edge member-tool bridge) for **both** agents with permission limits — not only on the Worker model path.

## Fail → fix the path (flag stays on)

If any row fails, keep `PANFILO_RUNTIME=on`, fix queue / consumer / apps/ai / case SSE, re-test in production. Do not roll the flag back to `off`.
