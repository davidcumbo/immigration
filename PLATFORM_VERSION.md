# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.3** |
| **Name** | Admin Utilizadores at scale + browse TTL (keeps 1.0.2 Panfilo) |
| **Declared** | 2026-11-11 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.2**: staff people list no longer exact-counts ~780k load-ramp rows; feed/sidebar TTLs share hot-path reads longer. **Does not replace** the Business Panfilo / Ads combine from 1.0.2 — both stay on this tip (see `.cursor/rules/no-erase-other-sessions.mdc`).

## 1.0.3 contents

- Migration `console_list_people` + partial index (excludes `load-ramp-%@himmih.internal`)
- `fetchConsolePeople` prefers the RPC (fallback: estimated count + hide load-ramp)
- Worker TTL: `FEED_PAGE` 180s, `HOME_SIDEBAR` 3 min
- Capacity phases runbook + no-erase-other-sessions agent rule

## 1.0.2 contents

- Merge `release/security-audit-2026-11-09` Ads/community tools into Business Panfilo without dropping case tools
- Remint/continue confirmation cards (Social + Business) when the model describes a write without calling the tool
- `assertAdsAccountAccess` on Ads write prepares that take an account id
- Case desk menu + suggestion chip restored on `/panfilo`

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
