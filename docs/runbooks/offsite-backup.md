# Runbook — off-site database backups (AWS, encrypted, daily)

Supabase keeps 7 daily physical backups of production, but they live in the same Supabase
account and cannot be downloaded (`walg_enabled: true`, physical). This system keeps an
independent, encrypted, verified logical copy in the owner's AWS account (Paris), which nothing
in Supabase — and nothing on the backup host itself — can read back or delete.

Owner-facing summary (Portuguese): `infra/offsite-backup/README.md`.

## Topology

```
Supabase (eu-west-1)                         AWS account "HIMMIH TRIP" 550054567263, eu-west-3 (Paris)
  Postgres 17 ── Supavisor session :5432 ◄── Lightsail "himmih-backup" (Ubuntu 24.04, 1 GB, IPv4 only, static IP)
  TLS verify-full (Supabase Root 2021 CA)       systemd timer, hourly at :23 → himmih-backup tick
  role backup_reader (read-only, BYPASSRLS)        pg_dump -Fc + pg_dumpall --roles-only
  allowlist: tunnel /32 + /128, backup /32         verify + restore test (local PostgreSQL 17 + PostGIS)
                                                   tar | age  → s3api put-object --if-none-match '*'
                                                                     │
                                                   S3 himmih-db-backup-550054567263-eu-west-3-an
                                                     daily/YYYY/MM/  (35 d + 30 d as old version)
                                                     monthly/YYYY/   (400 d + 30 d)
                                                   CloudWatch HIMMIH/Backup BackupAgeHours (hourly)
                                                     alarm himmih-backup-stale → SNS → owner's email
```

| Piece | Where | What it can do |
|---|---|---|
| `backup_reader` (migration `20261008183000`) | Supabase | Read every row (pg_read_all_data + BYPASSRLS). No write privilege, no CREATE, no membership but pg_read_all_data — the migration's audit refuses anything wider. Exception it cannot remove: pg_net's queue tables and pg_cron's run log grant writes to PUBLIC (every role has them). |
| Host DB password | `/etc/himmih-backup/pgpass` on the host only | Generated on the host; only its SCRAM verifier ever left it. |
| `himmih-backup-runner` IAM key | `/etc/himmih-backup/aws-credentials` | `s3:PutObject` on `daily/*` + `monthly/*`, `PutMetricData` in `HIMMIH/Backup`, `EnableAlarmActions` on one alarm, `sns:Publish` on one topic — all only from the host's static IP. No read, no list, no delete. |
| Bucket policy | S3 | Denies non-TLS; denies any `PutObject` without `If-None-Match` (no overwrite of history, for anyone); denies POST/presigned writes. |
| age public key | `infra/offsite-backup/host/age-recipients.txt`, host | Encrypt only. |
| **age private key** | owner's PC `%USERPROFILE%\.himmih-backup\age-identity.txt` + owner's offline copies | The ONLY way to open a backup. Lose it and every backup is noise. |
| Admin SSH key | owner's PC `%USERPROFILE%\.ssh\himmih-backup-lightsail` (RSA 4096) | SSH to the host; firewall allows the admin's /32 and Lightsail browser SSH only. |

## What a backup holds

`himmih-db-<UTC run id>.tar.age` = age(tar(`README.txt`, `manifest.json`, `roles.sql`, `db.pgdump`)).
`db.pgdump` is `pg_dump --format=custom` of the whole database: every schema, every table definition,
every row — except the ROWS (never the tables) listed in `EXCLUDE_TABLE_DATA`
(`scripts/offsite-backup.mjs`): live sessions, refresh tokens, one-time tokens, MFA/WebAuthn
challenges, PKCE/SAML flow state, OAuth authorization codes (a restore signs everyone in again),
pg_cron's run log, pg_net's queue/responses and Realtime messages/subscriptions. Foreign keys were
checked: every excluded parent's children are excluded too (test in `scripts/offsite-backup.test.mjs`).
`roles.sql` is `pg_dumpall --roles-only --no-role-passwords`. `manifest.json` holds the run, the
source, the tool versions, the SHA-256 of both files, the bootstrap superuser, the restore-test
result and every table's row count.

**Not in the database, so not in this backup:** files. Media are in Cloudflare R2 (separate
provider). Supabase Storage holds 4 objects in 2 buckets (`compliance-photos`, `news`, 0.8 MB, read
2026-10-08) — their metadata rows are backed up, their bytes are not.

Real retention (lifecycle "Days" round up to midnight UTC): daily copies listed ~35 days, then
recoverable as old versions for 30 more; monthly copies ~400 days (+30).

## Every night (what the host does)

Hourly tick at minute 23 UTC (no pg_cron job fires then). A backup runs when the host is armed and
(no backup yet) or (23.5 h since the last AND the hour is 03–06 UTC) or (30 h since the last, any
hour). Then, in order — each step checks its own result:

1. one probe connection (`select current_user, version, ssl …`). A **rejected password disarms the
   host** (Supabase bans an address after two failures) and emails;
2. server major must equal `PG_MAJOR`; read the bootstrap superuser (`supabase_admin`);
3. `pg_dumpall --roles-only --no-role-passwords`, then `pg_dump -Fc --no-subscriptions
   --lock-wait-timeout=120s --exclude-table-data=…`;
4. **verify**: archive readable (`pg_restore -l`); per-table row counts from the archive's COPY
   blocks; every live table with data present (catalog query right after the dump);
5. **restore test**: a throwaway PostgreSQL 17 (+PostGIS) on 127.0.0.1, `initdb -U supabase_admin`
   (PG16+ needs the grantor of `GRANTED BY` role grants to hold ADMIN — implicit only for the
   bootstrap superuser), `roles.sql` (only "role supabase_admin already exists" tolerated), then
   `pg_restore` without the `cron`/`net`/`vault` schemas and the pg_cron/pg_net/Vault extensions,
   which only exist on Supabase; zero errors required, then every restored table's count must
   equal the archive's;
6. manifest, `tar | age -R recipients`; plaintext deleted immediately;
7. `s3api put-object --if-none-match '*' --checksum-algorithm SHA256` (single PUT): S3's stored
   full-object SHA-256 must equal ours; daily, and monthly on the first success of each month;
8. state, `cloudwatch enable-alarm-actions` (the alarm is created silent), emails: first copy,
   recovered after a failure, or "copy made, but check it" (restore test failed, a table missing,
   a watched table lost >50 % of its rows since the last copy).

A failed verification never blocks the upload — a copy that failed its restore test is still a
copy; it is uploaded and the email says what failed. Failures email at most once per 6 h per kind.
Every tick publishes `BackupAgeHours` (hours since the last success, or since installation).
Alarm `himmih-backup-stale`: Maximum > 30 in 2 of 3 hourly periods, missing data = breaching (host
dead or silent → alarm within ~2–3 h).

## One-time setup, in order

0. **Keys on the admin PC** (done 2026-10-08): age identity `%USERPROFILE%\.himmih-backup\age-identity.txt`
   (public key in `host/age-recipients.txt`), SSH key `%USERPROFILE%\.ssh\himmih-backup-lightsail`.
   Both ACL'd to the user. The owner keeps two offline copies of the age identity.
1. **Render the CloudShell script** (fills the account, the admin PC's public /32 and the SSH key):
   `node scripts/offsite-backup.mjs render` → `Documents\HIMMIH-copias-de-seguranca\himmih-backup-aws.sh`.
2. **Owner, AWS CloudShell** (console → CloudShell; **"Open in new browser tab"**, otherwise
   "Download file" is missing), region any (the script pins eu-west-3): Actions → Upload file →
   the script; `bash himmih-backup-aws.sh`; type the alert email; when asked, Actions → Download
   file → `himmih-backup-handoff.json` → Downloads; Enter. The script shreds its copy however it
   ends (Enter, Ctrl-C, the tab closed); closing the tab before downloading means running it again
   with `--rotate-key`. The hand-off also carries the instance's SSH host keys as Lightsail
   recorded them (`get-instance-access-details`, host keys only), so the admin's first SSH is
   verified, not trusted on first use. Confirm the SNS subscription email. Safe to re-run;
   `--rotate-key` creates a second host key; `--forget` deletes a leftover hand-off.
3. **Provision** (PC): `node scripts/offsite-backup.mjs provision --handoff %USERPROFILE%\Downloads\himmih-backup-handoff.json`.
   Copies `infra/offsite-backup/host/` over SSH, runs `install.sh` (packages from Ubuntu + PGDG,
   AWS CLI v2 verified against the AWS CLI team key `FB5D B77F … 475C`, user `himmihbackup`,
   ufw, 1 GB swap, unattended upgrades with a 02:10 UTC reboot, the timer), shreds the hand-off,
   prints `alter role backup_reader password 'SCRAM-SHA-256$…'`. The host is **not armed**.
4. **Supabase** (in this order):
   - migration `20261008183000_offsite_backup_reader.sql`: rehearse rolled back
     (`OFFSITE_BACKUP_PRELUDE=supabase/migrations/20261008183000_offsite_backup_reader.sql node supabase/tests/offsite_backup_reader.mjs`,
     passed on production 2026-10-08), apply, then `node supabase/tests/offsite_backup_reader.mjs`;
   - the printed `alter role backup_reader password '<verifier>';` (a verifier, never a password:
     production logs DDL);
   - allowlist: the apply endpoint REPLACES the list, so pass every current entry plus the host:
     `node scripts/supabase-network-restrictions.mjs apply --allow 54.195.241.231/32 --allow 2a05:d018:1c39:8800:b40c:f6d0:c5d9:aaf9/128 --allow <host ip>/32`
     (the edge-db tool — on branch `arch/hyperdrive-edge` until it merges; `get` first — whatever
     is there now must be kept; it refuses more than 4 entries and anything wider than a host).
5. **Arm and run**: `node scripts/offsite-backup.mjs arm --host <ip>` (one probe; refuses on a
   rejected password), then `run --host <ip>` and read the log; `status --host <ip>`.
6. The first good backup turns the alarm's actions on and emails "first copy done".

## Is it working?

- `node scripts/offsite-backup.mjs status --host <ip>` — last success, object, size, SHA-256,
  restore-test result, last failure, next due.
- Logs on the host: `/var/lib/himmih-backup/logs/<run>.log` (14 days), `journalctl -u himmih-backup`.
- S3 console: `daily/<year>/<month>/` gets one object a day.
- No email is the normal state; the alarm emails when backups stop for 30 h or the host goes quiet.
- **What the host cannot vouch for itself.** The metric, the emails and the alarm's arming all come
  from the host's own key: a compromised host can keep reporting "fresh" while making nothing. The
  backups it already made stay safe (no read, no delete, no overwrite), but noticing that it
  stopped needs a check outside it: the owner glances at `daily/` in the S3 console monthly (one
  object per day), and the quarterly drill (Restore C) is the only check of the content — the
  host holds the public key, so it could upload well-formed garbage; only the private key tells.

## Restore

Every restore starts on a machine with PostgreSQL **17** client tools (psql ≥ 17.6: the dumps
carry `\restrict` lines) and age, with the private key:

```sh
age -d -i age-identity.txt himmih-db-<run>.tar.age | tar -xf -
sha256sum db.pgdump roles.sql            # = manifest.json
himmih-backup restore-test himmih-db-<run>.tar.age --identity age-identity.txt   # the full check, anywhere
```

**A. A few rows back** (someone deleted something): restore into a throwaway PostgreSQL 17 exactly
as the restore test does (`restore-test` leaves nothing; to keep the database, run its steps by
hand: `initdb -U supabase_admin`, `psql -f roles.sql`, `pg_restore -L <filtered list> -d …`), then
copy the rows back to production with `COPY … TO STDOUT` / `\copy` as postgres. Never restore over
production.

**B. Disaster: a new Supabase project.** NOT yet drilled against a real project — drill it once on a
free project before it is needed. Following the Supabase CLI's own procedure
(`supabase db dump` scripts, read 2026-10-08):
1. create the project; enable the extensions production has (postgis, pg_cron, pg_net, pg_trgm,
   pgcrypto, uuid-ossp, pg_stat_statements; Vault is there);
2. custom roles only (`backup_reader`, `himmih_edge`) from `roles.sql`, without passwords;
   reserved roles (`anon`, `authenticated`, `authenticator`, `postgres`, `service_role`,
   `supabase_*`, `dashboard_user`, `pgbouncer`) are the platform's;
3. schema: `pg_restore --schema-only -f schema.sql` with a list WITHOUT the platform schemas
   (`auth`, `storage`, `realtime`, `extensions`, `cron`, `net`, `vault`, `graphql*`, `pgbouncer`,
   `supabase_migrations`, `_realtime`, `_analytics`, `_supavisor`), event triggers and
   `CREATE EXTENSION`/`COMMENT ON EXTENSION` lines;
4. data: `pg_restore --data-only -f data.sql` for `public`, `auth` (without
   `auth.schema_migrations`), `storage` (without `storage.migrations`), and `cron.job` only if the
   jobs should run there;
5. `psql --single-transaction -v ON_ERROR_STOP=1 -f roles.sql -f schema.sql -c 'SET session_replication_role = replica' -f data.sql "$NEW_DB_URL"`;
6. by hand: Vault secrets (encrypted with the old project's key — re-create them), pg_cron jobs
   (review: they call production endpoints with secrets), auth settings (providers, SMTP,
   redirect URLs), Storage files (`compliance-photos`, `news`), network restrictions, SSL
   enforcement, the Worker/Pages environment (URL, keys), Realtime publication, then rotate every
   secret the dump contained.

**C. The drill** (quarterly; also after any change here): download one daily object from the S3
console, then on the PC, in Git Bash, with the EDB PostgreSQL 17 binaries and age (no host
configuration needed):

```sh
PG_BINDIR=<PostgreSQL 17 bin> AGE_BIN=<age.exe> RESTORE_LC=C \
  bash infra/offsite-backup/host/himmih-backup restore-test <himmih-db-….tar.age> --identity "$USERPROFILE/.himmih-backup/age-identity.txt"
```

It must end with `RESTORE TEST PASSED`. Record the date here. Drills done: (none yet).

## Rotation and expiry

| What | How | When |
|---|---|---|
| Host AWS key | **re-render first** (`node scripts/offsite-backup.mjs render`: the file pins the admin IP of the day it was made, and the script resets the SSH rule to it — it warns when that differs from the rule in place), then CloudShell `bash himmih-backup-aws.sh --rotate-key` → `provision --handoff …` → delete the old key in IAM | yearly, or on suspicion |
| DB password | on the host `python3 /usr/local/lib/himmih-backup/scram_verifier.py generate --rotate …` (same args as install.sh) → `alter role backup_reader password '<new verifier>'` → `arm` | yearly, or on suspicion |
| age key | new identity; ADD the new public key to `age-recipients.txt` (keep both), provision; keep the OLD private key as long as backups made with it exist (~430 days) | only if the private key may be exposed |
| Supabase Root 2021 CA | expires **2031-04-26**; new CA from the dashboard, update the pinned fingerprint in `install.sh` | before 2031 |
| AWS CLI team PGP key | expires **2027-07-01**; refresh `host/aws-cli-team.asc` + fingerprint from the AWS install page | before 2027-07 |
| PostgreSQL major | production → 18: the runner refuses (mismatch email); install `postgresql-client-18`/`postgresql-18`/PostGIS 18 and set `PG_MAJOR=18`, `PG_BINDIR` | on Supabase's upgrade |
| Admin IP change | the Lightsail firewall allows the old /32: Lightsail console → instance → Networking → edit the SSH rule (or use browser SSH) | when SSH times out |

## Failure modes

| Symptom (email / status) | Likely cause | Action |
|---|---|---|
| `FAILED at probe` "REJECTED the password … disarmed" | verifier not set / password rotated on one side | set the verifier; `arm` (one attempt) |
| `FAILED at probe` "cannot connect" | allowlist lacks the host /32; pooler host changed; Supabase down; IP banned | `get` the allowlist; check `aws-1-eu-west-1.pooler.supabase.com`; network-bans endpoint |
| `FAILED at preflight` major mismatch | Supabase upgraded Postgres | see Rotation |
| `FAILED at dump` lock timeout | a migration held an ACCESS EXCLUSIVE lock for 120 s | retries next hour; nothing to do unless it repeats |
| `FAILED at upload` AccessDenied | key rotated/deleted; static IP changed (policy is IP-bound) | re-render, re-run CloudShell setup (updates the policy), provision |
| `FAILED at upload` PreconditionFailed | key already exists (never in normal runs) | investigate: tampering or a retried lost response |
| "copy made, but check it" — restore test | a new object type the plain restore cannot host | read `/var/lib/himmih-backup/logs/<run>.log`; extend `RESTORE_SKIP_*` only for Supabase-only objects |
| "copy made, but check it" — tables dropped | real mass deletion, or a bug | look at production now; the previous copies are intact |
| Alarm email | no success for 30 h, or no metric for 2–3 h (host down, IAM key broken) | `status`; Lightsail console |

## Decommission

`disarm` the host; delete the Lightsail instance and static IP; `alter role backup_reader nologin`,
terminate its sessions, `drop role backup_reader`; remove its /32 from the allowlist (keeping the
others); delete the alarm, the SNS topic and the IAM user; keep the bucket until its last copy
expires (or empty it deliberately) — and keep the age private key until then.

## Cost (AWS list prices, 2026-10)

Lightsail micro (1 GB, IPv4, static IP free while attached) USD 7/month; S3 Standard ~1–2 GB a
few cents (~USD 0.024/GB-month in eu-west-3, uploads free); CloudWatch 1 alarm + 1 custom metric
~USD 0.40 (+ <1 cent of PutMetricData calls); SNS email within the free tier. ≈ USD 7.5/month.

## Files

- `infra/offsite-backup/aws-setup.sh` — CloudShell template (`scripts/offsite-backup.mjs render`)
- `infra/offsite-backup/host/` — `himmih-backup` (runner), `install.sh`, `scram_verifier.py`, systemd
  units, `backup.env.template`, the pinned CA and AWS CLI key, `age-recipients.txt`
- `infra/offsite-backup/test/e2e-local.sh` — the whole pipeline with real PostgreSQL 17 + age and a
  fake AWS (14 checks; needs `PG_BINDIR`, `AGE_DIR`, `PYTHON`)
- `scripts/offsite-backup.mjs` + `.test.mjs` — PC tool; CloudShell script against a stateful fake
  AWS CLI; runner logic; password generator; migration text
- `supabase/migrations/20261008183000_offsite_backup_reader.sql`, `supabase/tests/offsite_backup_reader.{sql,mjs}`
  (disposable-DB suite with mutation checks in `run_platform_db_tests.sh`; live suite)
