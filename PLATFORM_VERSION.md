# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.4** |
| **Name** | Full feed capacity weight (~14k posts) + load-ramp as real |
| **Declared** | 2026-11-11 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.3**: Home feed carries every approved post (cap 20_000) so viral/load-ramp weight is real for capacity soak; load-ramp accounts are indexed/listed as real members again. Keeps Panfilo 1.0.2 and admin Utilizadores 1.0.3 (see `.cursor/rules/no-erase-other-sessions.mdc`).

## 1.0.4 contents

- `feed_pool_posts` returns up to 20_000 approved posts (engagement-ordered); Worker `POOL_SIZES.posts` + `HOME_SESSION_MAX_IDS` + ranker `candidate_pool` match
- Ranker keeps recent+viral mix when a cut is needed; non-personalized ranks by engagement
- Load-ramp profiles re-included in Search projection + staff people list; short Search queries use title-only path
- Search country Destino links use ISO2 (DB + FE); events stay in the events group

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

Bump `package.json` `"version"` and this file together on every shippable release, then deploy Workers + Pages from that GitHub tip.
