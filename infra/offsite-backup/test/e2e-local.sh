#!/usr/bin/env bash
# The off-site backup end to end, on this machine, with the real tools and a fake AWS:
#   a Supabase-shaped source database (RLS everywhere, auth/storage/realtime/cron/vault/net
#   schemas, a partitioned table, an extension that must be left out of the restore test, a
#   table name that needs quoting, text with tabs/newlines/backslashes/accents), the REAL role
#   migration, the REAL password generator, the REAL runner — then decrypt what was "uploaded"
#   and restore it again as a drill.
#
#   PG_BINDIR=<PostgreSQL 17 bin> AGE_DIR=<dir with age and age-keygen> PYTHON=<python3> \
#     bash infra/offsite-backup/test/e2e-local.sh
#
# Works on Linux and on Windows (Git Bash + the EDB binaries). Uses ports 55501/55502 on
# 127.0.0.1 and a fresh temporary directory; leaves nothing running.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
HOSTDIR="$ROOT/infra/offsite-backup/host"
: "${PG_BINDIR:?PostgreSQL 17 bin directory}" "${AGE_DIR:?directory holding age and age-keygen}" "${PYTHON:=python3}"
win() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
AGE_BIN="$(win "$(command -v "$AGE_DIR/age" || command -v "$AGE_DIR/age.exe")")"
AGE_KEYGEN="$(command -v "$AGE_DIR/age-keygen" || command -v "$AGE_DIR/age-keygen.exe")"
SRC_PORT=55501
RESTORE_PORT=55502

T="$(mktemp -d)"
TW="$(win "$T")"
SRC="$T/src-pg"
pass=0
# A test extension with a configuration table dumped through a CONDITION — the pattern of
# PostGIS's spatial_ref_sys: CREATE EXTENSION inserts its own rows, pg_dump keeps only the rows
# the condition selects. Installed into this PostgreSQL's share dir for the run, removed after.
EXTDIR="$("$PG_BINDIR/pg_config" --sharedir | tr -d '\r')/extension"
cat >"$EXTDIR/himmih_cfgtest.control" <<'CTL'
comment = 'test only: a configuration table dumped through a condition, like PostGIS spatial_ref_sys'
default_version = '1.0'
relocatable = true
CTL
cat >"$EXTDIR/himmih_cfgtest--1.0.sql" <<'SQL'
create table cfg_ref (id integer primary key, label text);
insert into cfg_ref select g, 'system ' || g from generate_series(1, 50) g;
select pg_catalog.pg_extension_config_dump('cfg_ref', 'WHERE id > 1000');
SQL
cleanup() {
  local rc=$?
  rm -f "$EXTDIR/himmih_cfgtest.control" "$EXTDIR/himmih_cfgtest--1.0.sql"
  "$PG_BINDIR/pg_ctl" -D "$SRC" -m immediate -w stop >/dev/null 2>&1 || true
  if [ "$rc" != 0 ] && [ "${KEEP_ON_FAIL:-}" = 1 ]; then echo "kept for inspection: $T" >&2; else rm -rf "$T"; fi
}
trap cleanup EXIT
ok() { pass=$((pass + 1)); printf 'ok %2d  %s\n' "$pass" "$*"; }
die() { printf 'FAIL  %s\n' "$*" >&2; exit 1; }

# ── The source: a Supabase-shaped database with password authentication ───────────────────
SU_PW="$(head -c 18 /dev/urandom | od -An -tx1 | tr -d ' \n')"   # throwaway cluster, this run only
printf '%s\n' "$SU_PW" >"$T/su.pw"
"$PG_BINDIR/initdb" -D "$(win "$SRC")" -U postgres --pwfile="$TW/su.pw" -A scram-sha-256 -E UTF8 \
  --locale-provider=icu --icu-locale=en-US --lc-collate=C --lc-ctype=C --no-sync >/dev/null
"$PG_BINDIR/pg_ctl" -D "$(win "$SRC")" -l "$TW/src.log" -w -o "-c port=$SRC_PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=" start >/dev/null
export PGCLIENTENCODING=UTF8
su_psql() { PGPASSWORD="$SU_PW" "$PG_BINDIR/psql" -X -q -h 127.0.0.1 -p "$SRC_PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }

su_psql >/dev/null <<'SQL'
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role supabase_auth_admin nologin; create role supabase_storage_admin nologin;
create schema auth authorization supabase_auth_admin;
create schema storage authorization supabase_storage_admin;
create schema extensions; create schema realtime; create schema cron; create schema net; create schema vault;
create extension pgcrypto with schema extensions;
create extension pg_trgm with schema public;
-- stands in for pg_cron: an extension the restore test cannot host, in a schema it skips
create extension hstore with schema cron;
-- stands in for PostGIS: 50 rows of its own, plus 2 the "users" added (only those are dumped)
create extension himmih_cfgtest with schema extensions;
insert into extensions.cfg_ref values (1001, 'user one'), (1002, 'user two');

create table auth.users (id uuid primary key default extensions.gen_random_uuid(), email text unique, encrypted_password text);
create table auth.sessions (id uuid primary key default extensions.gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade);
create table auth.refresh_tokens (id bigserial primary key, token text not null, session_id uuid references auth.sessions(id) on delete cascade);
alter table auth.users owner to supabase_auth_admin; alter table auth.sessions owner to supabase_auth_admin; alter table auth.refresh_tokens owner to supabase_auth_admin;
alter table auth.users enable row level security; alter table auth.sessions enable row level security;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, full_name text, bio text);
alter table public.profiles enable row level security;
create policy profiles_own on public.profiles to authenticated using (id = auth.uid());
grant select on public.profiles to authenticated;
create table public."Mixed Case" (id serial primary key, "Note" text);
alter table public."Mixed Case" enable row level security;
create table public.events (id bigserial primary key, kind text not null, at timestamptz not null default now());
alter table public.events enable row level security;
create view public.profile_names as select id, full_name from public.profiles;
create index profiles_name_trgm on public.profiles using gin (full_name public.gin_trgm_ops);

create table storage.objects (id uuid primary key default extensions.gen_random_uuid(), bucket_id text, name text, owner uuid references auth.users(id));
alter table storage.objects owner to supabase_storage_admin; alter table storage.objects enable row level security;

create table realtime.messages (id bigserial, topic text, inserted_at date not null, primary key (id, inserted_at)) partition by range (inserted_at);
create table realtime.messages_2026_10_08 partition of realtime.messages for values from ('2026-10-08') to ('2026-10-09');
create table realtime.messages_2026_10_09 partition of realtime.messages for values from ('2026-10-09') to ('2026-10-10');
create table realtime.subscription (id bigserial primary key, entity text);

create table cron.job (jobid bigserial primary key, schedule text, command text, attrs cron.hstore);
create table net._http_response (id bigserial primary key, status_code int);
create table vault.secrets (id uuid primary key default extensions.gen_random_uuid(), secret text);

insert into auth.users (id, email, encrypted_password)
  select ('00000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, 'user' || g || '@example.test', 'bcrypt$' || g from generate_series(1, 40) g;
insert into auth.sessions (user_id) select id from auth.users;
insert into auth.refresh_tokens (token, session_id) select 'tok' || row_number() over (), id from auth.sessions;
insert into public.profiles (id, full_name, bio)
  select id, 'João Ñandú ' || row_number() over (), E'line one\nline two\ttabbed \\ backslash' from auth.users;
insert into public."Mixed Case" ("Note") values ('needs quoting'), (E'a\\.b'), ('\.');
insert into public.events (kind) select 'view' from generate_series(1, 5000);
insert into storage.objects (bucket_id, name, owner) select 'avatars', 'a' || row_number() over (), id from auth.users limit 5;
insert into realtime.messages (topic, inserted_at) values ('t', '2026-10-08'), ('t', '2026-10-09');
insert into realtime.subscription (entity) values ('public.profiles');
insert into cron.job (schedule, command, attrs) values ('*/5 * * * *', 'select 1', 'a=>1');
insert into net._http_response (status_code) values (200);
insert into vault.secrets (secret) values ('ciphertext');
SQL
ok "source database built (RLS on every table, $(su_psql -At -c "select count(*) from pg_class where relkind='r' and relnamespace::regnamespace::text in ('public','auth','storage','realtime','cron','net','vault')") tables)"

# ── The real role migration and the real password generator ────────────────────────────────
su_psql -f "$(win "$ROOT/supabase/migrations/20261008183000_offsite_backup_reader.sql")" >/dev/null
ok "migration 20261008183000 applied (its audit passed)"
mkdir -p "$T/etc" "$T/state"
"$PYTHON" "$(win "$HOSTDIR/scram_verifier.py")" generate --pgpass "$TW/etc/pgpass" --host 127.0.0.1 --port "$SRC_PORT" \
  --user backup_reader --verifier-out "$TW/etc/verifier" >/dev/null
grep -q '^127.0.0.1:55501:\*:backup_reader:[A-Za-z0-9_-]\{43\}$' "$T/etc/pgpass" || die "pgpass line malformed"
su_psql -c "alter role backup_reader password '$(cat "$T/etc/verifier")'" >/dev/null
"$PYTHON" "$(win "$HOSTDIR/scram_verifier.py")" check --pgpass "$TW/etc/pgpass" --verifier-file "$TW/etc/verifier" >/dev/null
ok "password generated, only its verifier set on the role; the pair checks"
PGPASSFILE="$TW/etc/pgpass" "$PG_BINDIR/psql" -X -At -h 127.0.0.1 -p "$SRC_PORT" -U backup_reader -d postgres \
  -c "set role authenticated" >"$T/setrole.out" 2>&1 && die "a backup_reader LOGIN session could SET ROLE authenticated"
grep -q 'permission denied to set role' "$T/setrole.out" || die "unexpected set role error: $(cat "$T/setrole.out")"
PGPASSFILE="$TW/etc/pgpass" "$PG_BINDIR/psql" -X -At -h 127.0.0.1 -p "$SRC_PORT" -U backup_reader -d postgres \
  -c "insert into public.events (kind) values ('x')" >"$T/write.out" 2>&1 && die "backup_reader could write"
grep -q 'read-only transaction' "$T/write.out" || die "unexpected write error: $(cat "$T/write.out")"
# The read-only default is a setting its holder can turn off; the privileges are what hold.
PGPASSFILE="$TW/etc/pgpass" "$PG_BINDIR/psql" -X -At -h 127.0.0.1 -p "$SRC_PORT" -U backup_reader -d postgres \
  -c "set default_transaction_read_only = off" -c "insert into public.events (kind) values ('x')" >"$T/write2.out" 2>&1 &&
  die "backup_reader could write once read-only was switched off"
grep -q 'permission denied for table events' "$T/write2.out" || die "unexpected write error: $(cat "$T/write2.out")"
[ "$(PGPASSFILE="$TW/etc/pgpass" "$PG_BINDIR/psql" -X -At -h 127.0.0.1 -p "$SRC_PORT" -U backup_reader -d postgres -c "show transaction_read_only")" = on ] ||
  die "a backup_reader session does not start read-only"
ok "a real backup_reader login: read-only session, cannot write, cannot become another role"

# ── The runner's configuration (a TEST age key — never the owner's) ────────────────────────
"$AGE_KEYGEN" -o "$TW/test-identity.txt" 2>/dev/null
"$AGE_KEYGEN" -y "$TW/test-identity.txt" >"$T/etc/recipients.txt"
mkdir -p "$T/fakeaws"
cat >"$T/etc/backup.env" <<ENV
PGHOST=127.0.0.1
PGPORT=$SRC_PORT
PGDATABASE=postgres
PGUSER=backup_reader
PGSSLMODE=disable
PGPASSFILE=$TW/etc/pgpass
PG_BINDIR=$(win "$PG_BINDIR")
PG_MAJOR=17
AGE_BIN=$AGE_BIN
AGE_RECIPIENTS_FILE=$TW/etc/recipients.txt
AWS_BIN=$ROOT/infra/offsite-backup/test/fake-aws
S3_BUCKET=test-backups
S3_REGION=eu-west-3
BUCKET_OWNER=111111111111
SNS_TOPIC_ARN=arn:aws:sns:eu-west-3:111111111111:himmih-backup-alerts
ALARM_NAME=himmih-backup-stale
STATE_DIR=$TW/state
EXCLUDE_TABLE_DATA=auth.sessions,auth.refresh_tokens,realtime.messages*,realtime.subscription,net._http_response
RESTORE_SKIP_SCHEMAS=cron,net,vault
RESTORE_SKIP_EXTENSIONS=hstore
RESTORE_PORT=$RESTORE_PORT
RESTORE_LC=C
WATCH_TABLES=auth.users,public.profiles,public.events
MIN_FREE_MB=10
ENV
export HIMMIH_BACKUP_CONFIG="$TW/etc/backup.env" HIMMIH_BACKUP_ALLOW_INSECURE=1 FAKE_AWS_DIR="$TW/fakeaws"
HIMMIH_BACKUP_ARCHIVE_README="$(win "$HOSTDIR/ARCHIVE-README.txt")"
export HIMMIH_BACKUP_ARCHIVE_README
HB=(bash "$HOSTDIR/himmih-backup")

"${HB[@]}" selftest >"$T/selftest.out" 2>&1 || { cat "$T/selftest.out"; die "selftest"; }
ok "selftest: tools, age recipients, AWS identity"

# ── Not armed: no connection at all ────────────────────────────────────────────────────────
"${HB[@]}" run >"$T/run0.out" 2>&1 && die "run succeeded while not armed"
grep -q 'not armed' "$T/run0.out" || die "run did not say it is not armed"
"${HB[@]}" tick >"$T/tick0.out" 2>&1 || die "tick failed while not armed"
grep -q 'no connection is attempted' "$T/tick0.out" || die "tick tried something while not armed"
grep -q 'BackupAgeHours' "$FAKE_AWS_DIR/metrics.log" || die "tick did not publish the metric"
ok "not armed: run refuses, tick connects to nothing and still publishes the metric"

# ── A wrong password disarms the host after ONE attempt ───────────────────────────────────
cp "$T/etc/pgpass" "$T/etc/pgpass.good"
sed -i 's/:[^:]*$/:wrong-password-wrong-password-wrong-pass/' "$T/etc/pgpass"
"${HB[@]}" arm >"$T/arm1.out" 2>&1 && die "arm succeeded with a wrong password"
[ -e "$T/state/state/auth_failed" ] || die "the rejected password was not recorded"
[ ! -e "$T/state/state/armed" ] || die "armed after a rejected password"
cp "$T/etc/pgpass.good" "$T/etc/pgpass"
"${HB[@]}" arm >"$T/arm2.out" 2>&1 || { cat "$T/arm2.out"; die "arm failed with the right password"; }
grep -q '^armed: backup_reader' "$T/arm2.out" || die "arm did not report the identity"
ok "a rejected password records itself and refuses to arm; the right one arms"

# ── The first backup ───────────────────────────────────────────────────────────────────────
"${HB[@]}" run >"$T/run1.out" 2>&1 || { cat "$T/run1.out"; die "the first backup failed"; }
grep -q 'restore test passed' "$T/run1.out" || { cat "$T/run1.out"; die "the restore test did not pass"; }
daily="$(find "$FAKE_AWS_DIR/s3/test-backups/daily" -name '*.tar.age' | head -n 1)"
monthly="$(find "$FAKE_AWS_DIR/s3/test-backups/monthly" -name '*.tar.age' | head -n 1)"
[ -s "$daily" ] && [ -s "$monthly" ] || die "daily and monthly objects were not both uploaded"
cmp -s "$daily" "$monthly" || die "the monthly copy differs from the daily one"
grep -q 'sha256=' "$daily.metadata" || die "no sha256 metadata on the object"
grep -q 'first copy done' "$FAKE_AWS_DIR/emails/"*.txt || die "no first-copy email"
grep -q 'himmih-backup-stale' "$FAKE_AWS_DIR/alarm.log" || die "the alarm's actions were not enabled"
[ ! -d "$T/state/work" ] || [ -z "$(ls -A "$T/state/work")" ] || die "the work directory was left behind"
[ -z "$(find "$T/state" -name 'db.pgdump' -o -name 'roles.sql' | head -n 1)" ] || die "a plaintext dump was left on disk"
head -c 21 "$daily" | grep -q 'age-encryption.org/v1' || die "the object is not age-encrypted"
# The success is stamped with the run's START (the run id), so long runs never shift the schedule.
run_id="$(basename "$daily" .tar.age)"; run_id="${run_id#himmih-db-}"
[ "$(date -u -d "@$(cat "$T/state/state/last_success")" +%Y%m%dT%H%M%SZ)" = "$run_id" ] || die "last_success is not the run's start"
ok "first backup: restore test passed, daily + monthly uploaded, alarm armed, first-copy email, no plaintext left"

# ── What is in it ──────────────────────────────────────────────────────────────────────────
mkdir -p "$T/x"
"$AGE_BIN" -d -i "$TW/test-identity.txt" "$(win "$daily")" | tar -C "$T/x" -xf -
for f in README.txt manifest.json roles.sql db.pgdump; do [ -s "$T/x/$f" ] || die "the archive lacks $f"; done
grep -q '"public.profiles": 40' "$T/x/manifest.json" || die "manifest: public.profiles should hold 40 rows"
grep -q '"public.\\"Mixed Case\\"": 3' "$T/x/manifest.json" || die "manifest: the quoted table is missing"
grep -q '"cron.job": 1' "$T/x/manifest.json" || die "manifest: cron.job rows should be in the backup"
grep -q '"extensions.cfg_ref": 2' "$T/x/manifest.json" || die "manifest: the extension config table should hold exactly the 2 user rows"
grep -q '"auth.sessions"' "$T/x/manifest.json" && die "manifest: auth.sessions rows should NOT be in the backup"
grep -q '"realtime.messages_2026_10_08"' "$T/x/manifest.json" && die "manifest: realtime messages should NOT be in the backup"
grep -q 'CREATE TABLE auth.sessions' <("$PG_BINDIR/pg_restore" --schema-only -f - "$(win "$T/x/db.pgdump")") || die "the auth.sessions TABLE must still be in the dump"
grep -q 'CREATE ROLE backup_reader' "$T/x/roles.sql" || die "roles.sql lacks the roles"
grep -Eq "PASSWORD '|ENCRYPTED PASSWORD|SCRAM-SHA-256\\$" "$T/x/roles.sql" && die "roles.sql carries a password"
[ "$(sha256sum "$T/x/db.pgdump" | cut -d' ' -f1)" = "$(grep -o '"db_pgdump_sha256": "[0-9a-f]*"' "$T/x/manifest.json" | grep -o '[0-9a-f]\{64\}')" ] || die "db.pgdump does not match the manifest"
ok "archive: manifest counts right (quoted name, accents), sessions/realtime rows left out, tables kept, no passwords"

# ── The drill: restore-test on the uploaded object ─────────────────────────────────────────
"${HB[@]}" restore-test "$(win "$daily")" --identity "$TW/test-identity.txt" >"$T/drill.out" 2>&1 || { cat "$T/drill.out"; die "restore-test on the uploaded object failed"; }
grep -q 'RESTORE TEST PASSED' "$T/drill.out" || die "restore-test did not pass"
cp "$daily" "$T/tampered.tar.age"
printf 'X' | dd of="$T/tampered.tar.age" bs=1 seek=300 conv=notrunc 2>/dev/null
"${HB[@]}" restore-test "$(win "$T/tampered.tar.age")" --identity "$TW/test-identity.txt" >"$T/tamper.out" 2>&1 && die "a tampered archive passed"
ok "drill: the uploaded object decrypts and restores; a one-byte change is refused"
# The same drill on a machine with no host configuration at all (the owner's PC).
HIMMIH_BACKUP_CONFIG="$TW/no-such-config.env" PG_BINDIR="$(win "$PG_BINDIR")" AGE_BIN="$AGE_BIN" RESTORE_LC=C RESTORE_PORT=55503 \
  "${HB[@]}" restore-test "$(win "$daily")" --identity "$TW/test-identity.txt" >"$T/drill2.out" 2>&1 || { cat "$T/drill2.out"; die "the config-less drill failed"; }
grep -q 'RESTORE TEST PASSED' "$T/drill2.out" || die "the config-less drill did not pass"
ok "drill without any host configuration (PG_BINDIR + AGE_BIN only) passes too"

# ── Schedule: not due right after a backup; due the next day in the window ─────────────────
"${HB[@]}" tick >"$T/tick1.out" 2>&1 || die "tick right after a backup failed"
grep -q 'not due' "$T/tick1.out" || die "tick right after a backup did not say 'not due'"
# The window is set around "24 h after the first backup", so the test holds at any hour.
last="$(cat "$T/state/state/last_success")"
next_window=$(( last + 86400 ))
h0="$(date -u -d "@$next_window" +%-H)"
printf 'RUN_HOURS_UTC=%s,%s,%s\n' "$h0" "$(( (h0 + 1) % 24 ))" "$(( (h0 + 2) % 24 ))" >>"$T/etc/backup.env"
HIMMIH_BACKUP_NOW=$(( next_window - 3 * 3600 )) "${HB[@]}" tick >"$T/tick1b.out" 2>&1 || die "an early tick failed"
grep -q 'not due' "$T/tick1b.out" || die "a tick 21 h after the backup was not 'not due'"
HIMMIH_BACKUP_NOW="$next_window" "${HB[@]}" tick >"$T/tick2.out" 2>&1 || { cat "$T/tick2.out"; die "the next day's tick failed"; }
grep -q 'inside the window' "$T/tick2.out" || die "the next day's tick did not back up"
[ "$(find "$FAKE_AWS_DIR/s3/test-backups/daily" -name '*.tar.age' | wc -l | tr -d ' ')" = 2 ] || die "expected two daily objects"
[ "$(find "$FAKE_AWS_DIR/s3/test-backups/monthly" -name '*.tar.age' | wc -l | tr -d ' ')" -le 2 ] || die "too many monthly copies"
ok "schedule: not due after a backup or 21 h later; due 24 h later inside the window"

# ── A watched table loses most of its rows → the copy is made, and an email says so ────────
su_psql -c "delete from public.profiles where full_name !~ ' 1\$'" >/dev/null   # ASCII only: Windows argv is not UTF-8
su_psql -c "drop table public.events" >/dev/null                               # a watched table that disappears
later=$(( $(cat "$T/state/state/last_success") + 86400 ))
HIMMIH_BACKUP_NOW="$later" "${HB[@]}" tick >"$T/tick3.out" 2>&1 || { cat "$T/tick3.out"; die "the watched-drop backup failed"; }
grep -l 'copy made, but check it' "$FAKE_AWS_DIR/emails/"*.txt >/dev/null || die "no warning email for the drop"
grep -q 'public.profiles: 40 -> ' "$FAKE_AWS_DIR/emails/"*.txt || die "the warning does not name the table"
grep -q 'public.events: 5000 -> table gone' "$FAKE_AWS_DIR/emails/"*.txt || die "the warning does not report the dropped table"
ok "a watched table dropping >50% or disappearing still gets backed up, and an email names it"

# ── Failures: S3 refuses → failure email, no success recorded, plaintext gone ──────────────
before="$(cat "$T/state/state/last_success")"
fail_at=$(( before + 86400 ))
FAKE_AWS_FAIL=put-object HIMMIH_BACKUP_NOW="$fail_at" "${HB[@]}" tick >"$T/tick4.out" 2>&1 && die "a failed upload reported success"
[ "$(cat "$T/state/state/last_success")" = "$before" ] || die "a failed upload moved last_success"
grep -q 'upload' "$T/state/state/last_failure_message" || die "the failure step was not recorded"
grep -l 'FAILED at upload' "$FAKE_AWS_DIR/emails/"*.txt >/dev/null || die "no failure email"
[ -z "$(find "$T/state" -name 'db.pgdump' | head -n 1)" ] || die "plaintext left after a failure"
FAKE_AWS_CHECKSUM=AAAA HIMMIH_BACKUP_NOW="$(( fail_at + 3600 ))" "${HB[@]}" tick >"$T/tick5.out" 2>&1 && die "a checksum mismatch reported success"
grep -q 'S3 stored SHA-256' "$T/state/state/last_failure_message" || die "the checksum mismatch was not the recorded failure"
ok "a refused upload and a wrong stored checksum both fail loudly, change nothing, leave no plaintext"
emails_before="$(ls "$FAKE_AWS_DIR/emails" | wc -l | tr -d ' ')"
FAKE_AWS_FAIL=put-object HIMMIH_BACKUP_NOW="$(( fail_at + 7200 ))" "${HB[@]}" tick >/dev/null 2>&1 || true
[ "$(ls "$FAKE_AWS_DIR/emails" | wc -l | tr -d ' ')" = "$emails_before" ] || die "a second failure within 6 h sent another email"
ok "failure emails are rate-limited (one per 6 h)"

printf '\nALL %d OFFSITE BACKUP END-TO-END CHECKS PASSED\n' "$pass"
