# Backup & restore — HIMMIH TRIP

**Platform:** immitrip.com · Supabase `aqntoiismiwfjnknjhyk` (eu-west-1) · R2 `immitrip-backups-private` · Worker `himmih-backup`  
**Timezone for ops windows:** run backups at **02:00 UTC** (not during 18:00–23:00 Europe/Lisbon).

This document covers **Fase 1+2** (shipped). Do **not** start Fase 3 (fake-backup cleanup) or schema moves until: **3 daily cron OK + 1 weekly cron OK + 1 restore-test OK + written owner approval.**

Check the gate anytime (Management API SQL):

```bash
node scripts/cloud-agent-secrets.mjs --require-sql
node scripts/ops-backup-gate.mjs          # exit 0 only when counts are met (approval still required)
node scripts/ops-backup-gate.mjs --json
```

Fase 3 table candidates (export-only until approved): [`docs/ops/fake_backup_tables_inventory_2026-12-15.csv`](docs/ops/fake_backup_tables_inventory_2026-12-15.csv).

---

## 1. What is already on (Supabase native)

| Control | Status |
| --- | --- |
| Org plan | **Pro** |
| WAL-G / physical backups | **On** |
| PITR | **On** — addon **`pitr_7` (7 days)** |
| Physical window (sample) | ~7 days rolling |

### Restore the whole database in ~15 minutes (Dashboard PITR)

1. Open [Supabase Dashboard](https://supabase.com/dashboard/project/aqntoiismiwfjnknjhyk) → **Database** → **Backups** (or **Point in time**).
2. Choose a timestamp within the PITR window (last 7 days).
3. Confirm restore. Prefer restoring into a **new project** when testing; production restore is destructive — owner approval required.
4. After restore: rotate keys if needed, redeploy Workers/Pages pointing at the restored project, smoke `#root` + Turnstile verify.
5. Expect order-of **15 minutes** for a Pro project of this size; large disk growth can take longer.

If you need **>7 days** PITR retention, upgrade the PITR addon (e.g. longer SKU when offered). Document the chosen retention in the next ops change.

---

## 2. Application backups (`himmih-backup`)

Dedicated Worker (not the main API). Objects are **AES-256-GCM** encrypted with `BACKUP_ENCRYPTION_KEY`. Each object has a **SHA-256** checksum in R2 metadata and in `ops_backup_runs`.

### R2 layout (`immitrip-backups-private` — private only)

| Path | Content |
| --- | --- |
| `supabase/daily/YYYY-MM-DD/schema.sql.enc` | Logical DDL for `public`/`auth`/`storage` base tables |
| `supabase/daily/YYYY-MM-DD/data-critical.sql.enc` | INSERT dump of critical tables |
| `supabase/daily/YYYY-MM-DD/config.json.enc` | Env **names**, wrangler filenames, settings table snapshots |
| `supabase/weekly/YYYY-Www/full.dump.enc` | Weekly logical dump (excludes event tables listed below) |
| `r2-manifest/YYYY-MM-DD/manifest.json.enc` | Checksums + prefix byte totals |
| `logs/YYYY-MM-DD/backup.log.enc` | Run log |

**Critical tables (daily):** `profiles`, `business_profiles`, `organizations`, `posts`, `bookings`, `services`, `ad_accounts`, `ad_campaigns`, `ad_ledger_entries`, `ad_payments`, `talent_jobs`, `community_groups`, `journey_profiles`.

**Worker row cap:** each table is capped (~10 000 rows / invocation) so the edge Worker stays within subrequest/CPU limits. Oversized tables are marked `TRUNCATED` in the SQL dump; **Supabase PITR remains the full-history restore path** (especially `profiles` ~780k rows and larger engagement tables).

**Weekly exclusions:** `short_view_events`, `post_views`, `ad_delivery_events` (and `*_backup_*` / `*_rollback_*` clutter). Full disaster recovery for huge tables still prefers **Supabase PITR**.

**Retention (Worker + policy):** daily >30d delete · weekly >90d delete · logs/manifests >180d · alert >50 GiB · stop weekly full >100 GiB (keep daily critical).

**Crons (UTC):** `0 2 * * *` daily + restore-test · `0 3 * * sun` weekly + restore-test · `0 4 * * *` retention.

### Admin UI

Console → **Platform → Backups** (`?tab=backups`). Administrator only (`is_admin()` → `staff_second_factor_ok()`).

| Action | API |
| --- | --- |
| List last 30 runs | `GET /api/backup/runs` |
| Manual backup | `POST /api/backup/run?reason=…` |
| Restore test | `POST /api/backup/restore-test` |
| Signed download (10 min) | `POST /api/backup/sign` then `GET` signed URL (still requires admin JWT) |

Console Access Worker forwards `/api/backup/*` to service binding `BACKUP` → `himmih-backup`.

---

## 3. Restore only one table

1. Download the relevant daily `data-critical.sql.enc` (or weekly full) via console Backups → Download (admin + signed URL).
2. Decrypt offline with `BACKUP_ENCRYPTION_KEY` (AES-256-GCM: 12-byte IV prefix + ciphertext). Verify SHA-256 against `ops_backup_runs.checksum` / manifest.
3. Extract the `INSERT INTO public.<table> …` block for that table.
4. In a **scratch** schema or staging project: `TRUNCATE`/`DELETE` only with owner approval; prefer `INSERT … ON CONFLICT` into a clone.
5. Never paste dumps into production without a written plan and a PITR rollback point.

---

## 4. Restore only one profile

1. From `data-critical.sql.enc`, locate the `profiles` INSERT rows (or query staging after a partial load).
2. Filter the row where `id = '<uuid>'` (and related `journey_profiles` / `business_profiles` if needed).
3. Apply on staging first; production only with approval.
4. Do **not** restore auth password hashes or MFA secrets from logs — those stay in Supabase Auth; use Auth admin tools / PITR for auth schema.

---

## 5. Restore test (automated)

`POST /api/backup/restore-test` (admin + 2FA via `is_admin()`):

1. Loads latest daily schema + critical dump from R2 (decrypt).
2. Creates `restore_test_YYYYMMDD`, bootstraps minimal critical tables.
3. Validates dump presence, live counts for `profiles` / `posts` / `ad_campaigns` / `journey_profiles`, reads one `journey_profiles` row, asserts RLS on those live tables.
4. Drops the temp schema.
5. Logs `ops_backup_runs` with `restore_test=true`. Failure → status **`untrusted`** + admin alert even if upload previously succeeded.

Weekly cron runs restore-test after the weekly backup.

---

## 6. Secrets (names only)

| Secret | Where |
| --- | --- |
| `BACKUP_ENCRYPTION_KEY` | `himmih-backup` Worker (32-byte key, base64 or 64-hex) |
| `SIGNING_SECRET` | signed download HMAC |
| `SUPABASE_SERVICE_ROLE_KEY` | metadata RPCs + PostgREST reads |
| `SUPABASE_ACCESS_TOKEN` | Management API SQL for schema dump + restore-test DDL |
| `BACKUP_ALERT_WEBHOOK_URL` | optional webhook on failure |

No backup file may have a public URL. No service_role in the browser.

---

## 7. Gate before Fase 3+

- [ ] ≥3 daily runs `status=ok`
- [ ] ≥1 weekly run `status=ok`
- [ ] ≥1 restore_test `status=ok`
- [ ] Owner written approval to proceed

Until then: **no DROP / no fake-backup cleanup / no domain schema moves.**
