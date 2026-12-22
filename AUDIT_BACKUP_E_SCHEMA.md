# AUDIT — Backup & Schema (Fase 0)

**Status: FASE 0 DONE · FASE 1+2 SHIPPED (1.0.429, PR #713) · FASE 3 BLOCKED on gate + written approval**  
**Date:** 2026-12-14 (Europe/Lisbon); inventory refresh 2026-12-15  
**Platform tip audited:** `17d7ee9027ce75c6d08e313f81cf61bd238a2fb3` (`origin/main` at audit)  
**Project:** Supabase `aqntoiismiwfjnknjhyk` (EDX IMMIGRATION, `eu-west-1`)  
**Rule of gold:** no DELETE/DROP / schema move until gate green (`node scripts/ops-backup-gate.mjs`) + written approval.

Fase 0 below remains **read-only evidence**. Fase 1+2 is live (`himmih-backup`, R2, console Backups). Do **not** start Fase 3 cleanup until the gate script prints READY **and** the owner approves in writing.

Companion inventory (all 345 `public` tables):  
[`docs/ops/public_tables_inventory_2026-12-14.csv`](docs/ops/public_tables_inventory_2026-12-14.csv)

Fase 3 candidates (refresh 2026-12-15, **no DROP**):  
[`docs/ops/fake_backup_tables_inventory_2026-12-15.csv`](docs/ops/fake_backup_tables_inventory_2026-12-15.csv) · gate: `node scripts/ops-backup-gate.mjs`

---

## Executive verdict

| Area | Finding |
| --- | --- |
| Schema sprawl | **345** tables in `public` only (~8 006 MB). No domain schemas (`core`/`social`/`ads`/…). |
| Fake “backups” in DB | **20** tables matching `%backup%` / `%rollback%`, total **~880 kB**. Not a disaster for disk, but clutter + confusion. Most hold **previous function definitions** for migration rollback, not data dumps. |
| Native Supabase backup | **Pro** org · **WAL-G enabled** · **PITR addon `pitr_7` (7 days) active**. Physical window ~2026-12-07 → 2026-12-14. |
| Custom backup Worker / R2 | **Live (post–Fase 1+2):** `himmih-backup`, R2 `immitrip-backups-private`, `ops_backup_runs`, `/api/backup/*`, console **Backups**. |
| Trust central | **Missing:** `trust_levels`, `restrictions`, `user_reputation`, `moderation_queue`. Moderation is split across `reports`, `moderation_log`, `post_moderation`, `community_reports`, `ad_moderation_cases`. |
| “Duplicates” | Mostly **different products**, not legacy twins. See §3. |

**Gate before any cleanup or schema move:** Fase 1+2 green (3 daily OK + 1 weekly OK + 1 restore-test OK) + written owner approval.

---

## 1. `public` inventory

### 1.1 Totals (live SQL, 2026-12-14)

| Metric | Value |
| --- | --- |
| `public` tables | **345** |
| `public` total size | **8 006 MB** |
| Other notable schemas | `auth` 1 217 MB (27 tables) · `extensions` · `cron` · `realtime` · `storage` · `vault` · `supabase_migrations` |
| Domain schemas (`core`, `social`, `ads`, …) | **none** |
| Approx. empty tables (`n_live_tup = 0`) | ~227 (stats lag possible) |

`last_stats` / analyze times are often stale (many null). “Data” below = last analyze/autoanalyze when present, not create-time (Postgres does not store table birth dates).

### 1.2 Top 20 largest `public` tables

| # | Size | Approx rows | Table | Last stats (UTC) |
| ---: | ---: | ---: | --- | --- |
| 1 | 4 823 MB | 18 561 557 | `stamps` | 2026-12-08 |
| 2 | 1 373 MB | 2 799 467 | `comments` | 2026-12-08 |
| 3 | 567 MB | 267 | `search_documents` | n/a |
| 4 | 316 MB | 778 739 | `profiles` | 2026-12-08 |
| 5 | 213 MB | 8 | `community_audit_log` | n/a |
| 6 | 134 MB | 9 | `reposts` | n/a |
| 7 | 116 MB | 14 232 | `posts` | 2026-12-10 |
| 8 | 109 MB | 240 419 | `messages` | 2026-12-08 |
| 9 | 90 MB | 8 | `market_wallets` | n/a |
| 10 | 90 MB | 8 | `ai_credit_wallets` | n/a |
| 11 | 56 MB | 175 794 | `poll_votes` | 2026-12-08 |
| 12 | 24 MB | 24 | `user_follows` | n/a |
| 13 | 22 MB | 53 002 | `path_signal_events` | 2026-12-08 |
| 14 | 6 824 kB | 58 | `engagement_ingest_receipts` | 2026-12-14 |
| 15 | 5 464 kB | 17 598 | `path_content_tags` | 2026-12-09 |
| 16 | 4 816 kB | 2 501 | `short_user_signals` | 2026-11-28 |
| 17 | 4 168 kB | 17 | `group_members` | n/a |
| 18 | 2 968 kB | 2 | `short_view_events` | n/a |
| 19 | 2 136 kB | 5 | `saved_items` | n/a |
| 20 | 2 088 kB | 0 | `turismo_posts` | 2026-12-12 |

**Note:** `stamps` (~18.5M rows / ~4.8 GB) dominates disk. Treat as a capacity/audit follow-up (possible soak/load residue) — **do not truncate in Fase 0**.

Full sorted list: CSV companion above.

---

## 2. `%backup%` / `%rollback%` tables (exact counts)

**20 tables · ~880 kB total.** None are referenced by runtime app `.from(...)` call sites; they appear in:

- generated `src/lib/database.types.ts`
- `supabase/migrations/*` (creators)
- `supabase/tests/*` (assert RLS closed + row counts)
- `docs/runbooks/*` (manual rollback recipes)

| Table | Exact rows | Size | Role (from migrations / docs) | Code / runbook refs |
| --- | ---: | ---: | --- | --- |
| `ops_business_card_rollback_20261106170300` | 16 | 120 kB | Prior definitions / settings for card payments | tests + docs |
| `business_rollback_20261107210000` | 21 | 96 kB | Console business requests function rollback | tests + docs |
| `platform_rollback_20261208140000` | 8 | 88 kB | African locale delivery language rollback | migration + tests |
| `panfilo_rollback_20261030105000` | 4 | 80 kB | Panfilo function defs | docs/runbooks/panfilo-mode.md |
| `platform_rollback_20261106180000` | 3 | 80 kB | Notification languages rollback | tests |
| `platform_rollback_20261106170000` | 2 | 48 kB | Platform texts rollback | tests |
| `accessibility_rollback_20261107200000` | 2 | 32 kB | Accessibility defs | tests |
| `business_rollback_20261106160000` | 2 | 32 kB | Business plans / reviews | tests + docs |
| `business_rollback_20261107140000` | 2 | 32 kB | Looks business/ads | tests + docs |
| `fin_rollback_20261106170000` | 2 | 32 kB | Finance functions | docs |
| `fin_rollback_20261106170400` | 3 | 32 kB | Transfer evidence functions | docs/runbooks/transfer-evidence.md |
| `ops_ads_currency_backup_20261106` | 34 | 32 kB | Ads currency ops snapshot | types only (app) |
| `ops_catalogue_backup_20261101` | 27 | 32 kB | Catalogue ops snapshot | types only |
| `ops_usd_listings_backup_20261106` | 25 | 32 kB | USD listings snapshot | types only |
| `panfilo_rollback_20261030` | 2 | 32 kB | Panfilo booking/hub rollback | docs + tests |
| `panfilo_rollback_20261031100000` | 2 | 32 kB | Panfilo texts rollback | tests |
| `business_profiles_identity_backup_20261023` | 10 | 16 kB | Specialist identity pre-change rows | **docs/runbooks/specialist-profile-rollback.sql** + tests |
| `reviews_ownerless_page_backup_20261023` | 2 | 16 kB | Reviews remap backup | same runbook + tests |
| `business_followers_backup_20261023` | 16 | 8 kB | Followers remap backup | same runbook + tests |
| `posts_business_id_backup_20261023` | 4 | 8 kB | Posts↔business remap backup | same runbook + tests |

### Fase 3 preview (not executed)

| Class | Recommendation **after** real backups are green |
| --- | --- |
| `*_rollback_*` holding `CREATE OR REPLACE FUNCTION` JSON | Export CSV → R2 → keep only until matching migration is permanently trusted; then archive schema or DROP with approval. **Do not DROP while runbooks/tests still assert them.** |
| `*_backup_20261023` identity family | **Referenced by rollback runbook + SQL tests.** Prefer `legacy_*` rename or keep until runbook retired — **not** blind DROP. |
| `ops_*_backup_*` | Low size; export then archive after confirming unused by ops scripts. |

---

## 3. Duplicate / lookalike audit (codebase + live counts)

Exact live counts (2026-12-14):

| Table | Rows | Size | Verdict |
| --- | ---: | ---: | --- |
| `messages` | 240 419 | 109 MB | **Live — community/group chat** (`ChatGroupPage`, topic counts, mentions). |
| `direct_messages` | 159 | 256 kB | **Live — 1:1 DMs** (`MessagesPage`, inbox summary). Not a twin of `messages`. |
| `chat_history` | 38 | 112 kB | **Separate** — event Q&A (`event_id`, `question`, `answer`). Not messaging. |
| `admin_user_messages` | 33 | 184 kB | **Staff ↔ member** console messages. |
| `posts` | 14 232 | 116 MB | **Primary social feed posts**. |
| `video_posts` | 0 | 56 kB | **Legacy/admin external video link rows**. Only `AdminBusinessDetail` `.from('video_posts')`. Empty. Candidate for later archive **after** backup — not same as Shorts. |
| `turismo_posts` | 0 | 2 088 kB | **Stories strip** (24h media). Live code path; empty in prod right now. |
| `blog_posts` | 58 | 536 kB | **Institutional/blog** (`BlogPage`). Separate product surface. |
| `shorts` | 41 | 416 kB | Vertical video product (not `video_posts`). |
| `stories` | 0 | 48 kB | Exists; tray uses `turismo_posts` in current feed path. Clarify in Fase 4 mapping. |
| `market_items` | 52 | 200 kB | **Live market** (`ProfilePage`). |
| `products` | — | — | **Does not exist** in `public`. No `database.types` table. Earlier “products” suspicion is a false duplicate. |
| `business_profiles` | 10 | 448 kB | **Member business pages** (specialists / pages). Heavily used. |
| `organizations` | 3 | 112 kB | **HIMMIH Business orgs** (legal entity, verification). Different from `business_profiles`. |
| `partner_profiles` | 0 | 24 kB | **Partner offering** keyed by `organization_id`. Empty; schema live for Business partners. |

**Conclusion:** do **not** merge these tables. Fase 4 should map each to a domain schema with compatibility views — not collapse them.

---

## 4. Supabase native backup / plan

| Check | Result |
| --- | --- |
| Org plan | **`pro`** (`yngkatmwnjiyqgqtbrlp`) |
| Compute addon | Small (`ci_small`, ~2 GB RAM, pooler 400) |
| WAL-G / physical backups | **`walg_enabled: true`** |
| PITR | **`pitr_enabled: true`** · addon **`pitr_7` = 7 days** |
| Physical window | earliest **2026-12-07 21:41 UTC** · latest **2026-12-14 21:41 UTC** (~7 d) |
| API `backups[]` list | empty array (normal when only physical/PITR metadata is exposed) |

### Interpretation vs prompt

- Daily / physical backup path: **active** (WAL-G).
- PITR: **active on Pro with 7-day addon** — not “missing”; upgrade path for longer retention would be a longer PITR SKU (e.g. 14/28 d when offered), not “enable PITR from zero”.
- This is **necessary but not sufficient** vs the prompt’s custom encrypted R2 pipeline + restore-test + admin UI.

Dashboard restore steps for Fase 1.2 belong in `BACKUP_RESTORE.md` (**not written yet** — blocked until Fase 1 approval).

---

## 5. Cloudflare R2 + Workers + crons

### 5.1 R2 buckets (live account list)

| Bucket | Location | Created (UTC) | Bound in repo |
| --- | --- | --- | --- |
| `immigration-media` | ENAM | 2026-07-24 | `MEDIA` — main + AI workers |
| `immigration-search-index` | ENAM | 2026-09-12 | `SEARCH_INDEX` — main worker |
| `himmih-soak-pools` | WEUR | 2026-11-12 | soak worker |

**Missing (required by Fase 1):** `immitrip-backups-private` — does not exist.

### 5.2 Supabase Storage buckets

| Name | Public | Size limit |
| --- | --- | --- |
| `compliance-photos` | private | 3 MiB |
| `news` | **public** | 4 MiB |

### 5.3 Workers (live)

`immigration`, `immigration-ai`, `immigration-social`, `immigration-panfilo`, `immigration-realtime`, `immigration-chatbot`, `himmih-console`, `himmih-soak`.

**No `backup-worker`.**

### 5.4 Crons

**Main worker** (`wrangler.worker.jsonc`): `*/5`, `*/2`, `3-59/5` — feed/jobs/housekeeping (not backups).  
**AI worker:** `*/4` keep-warm.  
**pg_cron (active samples):** expired topics/stories, journey reminders, billing, business daily jobs, push housekeeping — **no backup job**.

---

## 6. Trust / moderation gap (Fase 5 preview only)

| Desired (`core.*`) | Exists today? | Related live tables (counts) |
| --- | --- | --- |
| `trust_levels` | **No** | — |
| `restrictions` | **No** | Account status copy exists in i18n; enforcement is scattered (ban / page deactivation / Ads limits), not a central `cannot_post` table |
| `user_reputation` | **No** | — |
| `moderation_queue` | **No** | `reports` 7 · `moderation_log` 712 · `post_moderation` 7 · `community_reports` 0 · `ad_moderation_cases` 20 |
| `ops_backup_runs` | **No** | — |

---

## 7. Risk register (for approval)

1. **No application-owned encrypted offsite dump** — recovery today = Supabase Dashboard PITR/physical only (7 d).  
2. **`stamps` + `comments` size** — any future `pg_dump` full weekly must stream + encrypt carefully; cost alerts at 50/100 GB matter.  
3. **Rollback tables are intentional migration safety nets** — treating all as “lixo” without runbook updates would break documented emergency restore paths.  
4. **Schema-per-domain (Fase 4)** touches every PostgREST/client path — must keep `public` views 30 d and ship **one domain per deploy**.  
5. **Worker split (Fase 4)** is a large operational change; Ads isolation already partially exists as separate product routes — still no separate `ads-worker` binary today.  
6. **Golden rule:** fail closed — if Fase 1/2 fails, **stop everything** and alert; never silent.

---

## 8. Proposed order after written approval (not started)

1. **Fase 1** — private R2 `immitrip-backups-private` · `backup-worker` · daily/weekly crons · encryption · `ops_backup_runs` · admin page.  
2. **Fase 2** — restore-test endpoint + Sunday schedule · `BACKUP_RESTORE.md` · gate: 3 daily + 1 weekly + 1 restore OK.  
3. **Fase 3** — CSV export of fake backups · code/runbook check · archive/`legacy_*`/DROP only with proof in new backups.  
4. **Fase 4** — `ALTER … SET SCHEMA` domain-by-domain with `public` views (ads → business → community → social → journey → booking → panfilo).  
5. **Fase 5** — `core.trust_levels` / `restrictions` / `moderation_queue` / `user_reputation` + Worker gates.  
6. **`CHECKLIST.md`** close-out.

---

## 9. Owner decision needed

Please reply in writing with one of:

- **APPROVE Fase 1+2 only** (recommended) — implement backup Worker + restore-test; stop again before Fase 3.  
- **APPROVE full roadmap** — still execute gates in order; no DROP before restore green.  
- **REJECT / change scope** — list what to alter (e.g. PITR retention purchase, exclude `stamps` from weekly full, keep all `*_rollback_*` forever).

**No further production changes from this session until that reply.**
