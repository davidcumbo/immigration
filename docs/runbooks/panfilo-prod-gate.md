# Panfilo production gate (owner, 2026-11-13)

**Rule:** do not publish (`PANFILO_RUNTIME=on`, Workers/Pages ship of that path) until every Social and Business Panfilo capability below passes **in production**.

## Must pass before publish

### Shared

1. `immigration-ai` `/healthz` → `graph=langgraph_postgres` (checkpointer ready).
2. Live Worker var `PANFILO_RUNTIME` matches the intended experiment (`off` until the list below is green with `on`).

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

## Fail → stay off

If any row fails with `PANFILO_RUNTIME=on`, leave the flag **off**, fix, re-test in production, then publish.
