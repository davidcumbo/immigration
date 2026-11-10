# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.1** |
| **Name** | Business Panfilo = Business Agent |
| **Declared** | 2026-11-10 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.0**: HIMMIH Business `/panfilo` is the Business Agent (emigration cases, regulations, HITL desk) as well as the commercial org assistant. Local and production must track the GitHub tip (see `AGENTS.md` and `.cursor/rules/version-sync-three-sites.mdc`).

## 1.0.1 contents

- Org ↔ Panfilo business tenant (`panfilo_ensure_business_tenant` + RPCs)
- Case tools on Business Panfilo chat (`list_emigration_cases`, `get_emigration_case`, `list_pending_case_approvals`, `search_emigration_regulations`)
- Nav chat `/panfilo` + case desk `/panfilo/cases` with cross-links
- Prompt/openings identify the Business Agent; never claim visa approval

## Baseline 1.0.0 (2026-11-10)

- First full platform release (HIMMIH social + Business + Ads + Workers + soak/capacity hot-path)
- Capacity hot-path: `capacity/hot-path-100k` / [#16](https://github.com/davidcumbo/immigration/pull/16)
- `package.json` `"version"` must equal the table above
- In-app: Settings footer (`src/lib/PlatformVersionFooter.tsx`) on HIMMIH, Business and Ads

## Next versions

- Patch/minor/major only after the change is on GitHub.
- Deploy production only from the git commit that carries the new version.
