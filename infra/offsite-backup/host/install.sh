#!/usr/bin/env bash
# install.sh — sets up, or updates, the off-site backup host (docs/runbooks/offsite-backup.md).
#
#   sudo bash install.sh --answers <answers.env> [--aws-credentials <file>]
#
# Idempotent: run it again to update the runner, the units or the configuration; it never
# replaces an existing database password (rotate with scram_verifier.py --rotate) and only
# installs AWS credentials when a file is given (the file is shredded afterwards).
#
# <answers.env> holds the non-secret facts, KEY=value, written by scripts/offsite-backup.mjs:
#   PGHOST PGUSER S3_BUCKET S3_REGION SNS_TOPIC_ARN ALARM_NAME BUCKET_OWNER
#   EXCLUDE_TABLE_DATA RESTORE_SKIP_SCHEMAS RESTORE_SKIP_EXTENSIONS
# Everything else (the age public key, the Supabase CA) ships next to this script.
#
# Prints, at the end, the SCRAM-SHA-256 verifier of the database password (never the password).
set -euo pipefail
umask 022

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ANSWERS=''
AWS_CREDS=''
while [ $# -gt 0 ]; do
  case "$1" in
    --answers) ANSWERS="${2:-}"; shift 2 ;;
    --aws-credentials) AWS_CREDS="${2:-}"; shift 2 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done

say() { printf '\n== %s\n' "$*"; }
fail() { printf 'install.sh: %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || fail "run as root (sudo bash install.sh …)"
[ -r "$ANSWERS" ] || fail "--answers <file> is required"
. /etc/os-release
[ "${ID:-}" = ubuntu ] && [ "${VERSION_ID:-}" = 24.04 ] || fail "this installer targets Ubuntu 24.04 (found ${PRETTY_NAME:-unknown})"

# ── The answers, read as data ───────────────────────────────────────────────────────────────
declare -A A=()
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"
  case "$line" in '' | '#'*) continue ;; esac
  [[ "$line" =~ ^([A-Z][A-Z0-9_]*)=(.*)$ ]] || fail "answers: not KEY=value: $line"
  A[${BASH_REMATCH[1]}]="${BASH_REMATCH[2]}"
done <"$ANSWERS"
for key in PGHOST PGUSER S3_BUCKET S3_REGION SNS_TOPIC_ARN ALARM_NAME BUCKET_OWNER EXCLUDE_TABLE_DATA RESTORE_SKIP_SCHEMAS RESTORE_SKIP_EXTENSIONS; do
  [ -n "${A[$key]:-}" ] || fail "answers: $key is missing"
done
[[ "${A[PGHOST]}" =~ ^[a-z0-9.-]+$ && "${A[PGUSER]}" =~ ^[a-z_][a-z0-9_.]*$ ]] || fail "answers: PGHOST/PGUSER not plain"
[[ "${A[S3_BUCKET]}" =~ ^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$ ]] || fail "answers: S3_BUCKET is not a bucket name"
[[ "${A[S3_REGION]}" =~ ^[a-z]{2}(-[a-z]+)+-[0-9]$ ]] || fail "answers: S3_REGION is not a region"
[[ "${A[SNS_TOPIC_ARN]}" =~ ^arn:aws:sns:[a-z0-9-]+:[0-9]{12}:[A-Za-z0-9_-]+$ ]] || fail "answers: SNS_TOPIC_ARN"
[[ "${A[ALARM_NAME]}" =~ ^[A-Za-z0-9._-]+$ ]] || fail "answers: ALARM_NAME"
[[ "${A[BUCKET_OWNER]}" =~ ^[0-9]{12}$ ]] || fail "answers: BUCKET_OWNER is an account id"

# ── 1. Packages ─────────────────────────────────────────────────────────────────────────────
export DEBIAN_FRONTEND=noninteractive
# DPkg::Lock::Timeout: a freshly booted instance may still be running apt-daily or
# unattended-upgrades; apt-get then waits (up to 10 min) instead of failing on the dpkg lock.
say "packages: Ubuntu's own (age, python3, ufw, postgresql-common …)"
apt-get -o DPkg::Lock::Timeout=600 update -q
apt-get -o DPkg::Lock::Timeout=600 install -y -q ca-certificates curl gnupg unzip age python3 ufw openssl postgresql-common unattended-upgrades

# No Postgres server may run on this host except the runner's throwaway one: the Debian wrapper
# must not create (and start) a "main" cluster when postgresql-17 is installed.
sed -i -E 's/^[#[:space:]]*create_main_cluster[[:space:]]*=.*/create_main_cluster = false/' /etc/postgresql-common/createcluster.conf
grep -Eq '^create_main_cluster = false$' /etc/postgresql-common/createcluster.conf ||
  printf 'create_main_cluster = false\n' >>/etc/postgresql-common/createcluster.conf

say "packages: PostgreSQL 17 client and server tools + PostGIS, from apt.postgresql.org (signed)"
if [ ! -e /etc/apt/sources.list.d/pgdg.sources ] && [ ! -e /etc/apt/sources.list.d/pgdg.list ]; then
  /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
fi
apt-get -o DPkg::Lock::Timeout=600 install -y -q postgresql-client-17 postgresql-17 postgresql-17-postgis-3
if command -v pg_lsclusters >/dev/null && [ -n "$(pg_lsclusters -h 2>/dev/null)" ]; then
  fail "a PostgreSQL cluster exists on this host ($(pg_lsclusters -h | head -n 1)); this installer expected none"
fi
systemctl disable --now postgresql >/dev/null 2>&1 || true

# Security updates keep coming without anyone logging in; PostgreSQL minors from the PGDG
# repository too; a kernel update reboots at 02:10 UTC, outside the 03–06 UTC backup window.
cat >/etc/apt/apt.conf.d/52himmih-backup-unattended <<'CONF'
Unattended-Upgrade::Origins-Pattern {
  "origin=apt.postgresql.org,archive=noble-pgdg";
};
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "02:10";
CONF
systemctl enable --now unattended-upgrades >/dev/null 2>&1 || true

# ── 2. AWS CLI v2, verified with the AWS CLI team's PGP key before it runs ─────────────────
# Key and fingerprint copied from https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html
# on 2026-10-08 (the key expires 2027-07-01 — after that, refresh it from the same page).
readonly AWS_CLI_FINGERPRINT=FB5DB77FD5C118B80511ADA8A6310ACC4672475C
readonly AWS_CLI_MIN=2.17.34   # s3api put-object --if-none-match
aws_cli_ok() {
  [ -x /usr/local/bin/aws ] || return 1
  local v
  v="$(/usr/local/bin/aws --version 2>&1 | sed -nE 's#^aws-cli/([0-9.]+).*#\1#p')"
  [ -n "$v" ] && [ "$(printf '%s\n%s\n' "$AWS_CLI_MIN" "$v" | sort -V | head -n 1)" = "$AWS_CLI_MIN" ]
}
if ! aws_cli_ok; then
  say "AWS CLI v2: download, verify the signature, install"
  arch="$(uname -m)"
  case "$arch" in x86_64 | aarch64) ;; *) fail "unsupported architecture $arch" ;; esac
  dl="$(mktemp -d)"
  export GNUPGHOME="$dl/gnupg"
  mkdir -m 700 "$GNUPGHOME"
  curl -fsSL -o "$dl/awscliv2.zip" "https://awscli.amazonaws.com/awscli-exe-linux-$arch.zip"
  curl -fsSL -o "$dl/awscliv2.sig" "https://awscli.amazonaws.com/awscli-exe-linux-$arch.zip.sig"
  gpg --batch --quiet --import "$HERE/aws-cli-team.asc"
  got="$(gpg --batch --with-colons --fingerprint | awk -F: '$1 == "fpr" { print $10; exit }')"
  [ "$got" = "$AWS_CLI_FINGERPRINT" ] || fail "the AWS CLI key file has fingerprint $got, expected $AWS_CLI_FINGERPRINT"
  gpg --batch --status-fd 1 --verify "$dl/awscliv2.sig" "$dl/awscliv2.zip" 2>/dev/null | grep -q "^\[GNUPG:\] VALIDSIG $AWS_CLI_FINGERPRINT " ||
    fail "the AWS CLI download does not carry a valid signature from $AWS_CLI_FINGERPRINT"
  unzip -q "$dl/awscliv2.zip" -d "$dl"
  "$dl/aws/install" --update --install-dir /usr/local/aws-cli --bin-dir /usr/local/bin >/dev/null
  unset GNUPGHOME
  rm -rf "$dl"
  aws_cli_ok || fail "the AWS CLI did not install"
fi
echo "aws: $(/usr/local/bin/aws --version 2>&1)"

# ── 3. The user, the directories, the files ────────────────────────────────────────────────
say "the himmihbackup user and its directories"
if ! id himmihbackup >/dev/null 2>&1; then
  useradd --system --home-dir /var/lib/himmih-backup --shell /usr/sbin/nologin himmihbackup
fi
install -d -o himmihbackup -g himmihbackup -m 0700 /var/lib/himmih-backup /var/lib/himmih-backup/tmp \
  /var/lib/himmih-backup/state /var/lib/himmih-backup/logs
install -d -o root -g himmihbackup -m 0750 /etc/himmih-backup
install -d -o root -g root -m 0755 /usr/local/lib/himmih-backup

install -o root -g root -m 0755 "$HERE/himmih-backup" /usr/local/lib/himmih-backup/himmih-backup
install -o root -g root -m 0755 "$HERE/scram_verifier.py" /usr/local/lib/himmih-backup/scram_verifier.py
install -o root -g root -m 0644 "$HERE/ARCHIVE-README.txt" /usr/local/lib/himmih-backup/ARCHIVE-README.txt
ln -sf /usr/local/lib/himmih-backup/himmih-backup /usr/local/bin/himmih-backup

# The Supabase root CA, pinned by fingerprint (the same certificate the pooler's chain ends in).
readonly CA_SHA256=80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA
got="$(openssl x509 -in "$HERE/supabase-root-2021-ca.crt" -noout -fingerprint -sha256 | cut -d= -f2)"
[ "$got" = "$CA_SHA256" ] || fail "supabase-root-2021-ca.crt has fingerprint $got, expected $CA_SHA256"
install -o root -g root -m 0644 "$HERE/supabase-root-2021-ca.crt" /etc/himmih-backup/supabase-root-2021-ca.crt

grep -Eq '^age1[0-9a-z]{58}$' "$HERE/age-recipients.txt" || fail "age-recipients.txt holds no age public key"
install -o root -g root -m 0644 "$HERE/age-recipients.txt" /etc/himmih-backup/age-recipients.txt

# The configuration, from the template and the answers (values were checked above; the runner
# checks them again on every start).
render_config() {
  local out
  out="$(cat "$HERE/backup.env.template")"
  local key
  for key in PGHOST PGUSER S3_BUCKET S3_REGION SNS_TOPIC_ARN ALARM_NAME BUCKET_OWNER EXCLUDE_TABLE_DATA RESTORE_SKIP_SCHEMAS RESTORE_SKIP_EXTENSIONS; do
    # Quoted replacement: bash 5.2 (patsub_replacement) would otherwise expand '&'.
    out="${out//@@$key@@/"${A[$key]}"}"
  done
  if printf '%s' "$out" | grep -q '@@'; then fail "backup.env.template has an unfilled placeholder"; fi
  printf '%s\n' "$out"
}
render_config >/etc/himmih-backup/backup.env.new
chown root:himmihbackup /etc/himmih-backup/backup.env.new
chmod 0640 /etc/himmih-backup/backup.env.new
mv -f /etc/himmih-backup/backup.env.new /etc/himmih-backup/backup.env
printf '[default]\nregion = %s\ncli_pager =\ns3 =\n  preferred_transfer_client = classic\n' "${A[S3_REGION]}" >/etc/himmih-backup/aws-config
chown root:himmihbackup /etc/himmih-backup/aws-config
chmod 0640 /etc/himmih-backup/aws-config

# ── 4. Secrets ──────────────────────────────────────────────────────────────────────────────
if [ -n "$AWS_CREDS" ]; then
  say "AWS credentials for the put-only key"
  [ -r "$AWS_CREDS" ] || fail "cannot read $AWS_CREDS"
  grep -Eq '^aws_access_key_id = AKIA[A-Z0-9]{16}$' "$AWS_CREDS" && grep -Eq '^aws_secret_access_key = [A-Za-z0-9/+]{40}$' "$AWS_CREDS" ||
    fail "$AWS_CREDS is not an [default] credentials file with one access key"
  install -o root -g himmihbackup -m 0640 "$AWS_CREDS" /etc/himmih-backup/aws-credentials
  shred -u "$AWS_CREDS" 2>/dev/null || rm -f "$AWS_CREDS"
fi
[ -s /etc/himmih-backup/aws-credentials ] || fail "no AWS credentials installed yet (pass --aws-credentials <file>)"

if [ ! -e /etc/himmih-backup/pgpass ]; then
  say "the database password: generated here, kept here; only its SCRAM verifier leaves this host"
  python3 /usr/local/lib/himmih-backup/scram_verifier.py generate --pgpass /etc/himmih-backup/pgpass \
    --host "${A[PGHOST]}" --port 5432 --user "${A[PGUSER]}" --verifier-out /etc/himmih-backup/backup_reader.verifier >/dev/null
fi
# libpq ignores a password file that its user does not own or that others can read.
chown himmihbackup:himmihbackup /etc/himmih-backup/pgpass
chmod 0600 /etc/himmih-backup/pgpass
chown root:root /etc/himmih-backup/backup_reader.verifier
chmod 0644 /etc/himmih-backup/backup_reader.verifier

# ── 5. Memory, firewall, units ──────────────────────────────────────────────────────────────
if [ "$(swapon --noheadings | wc -l)" = 0 ] && [ "$(awk '/MemTotal/ { print $2 }' /proc/meminfo)" -lt 2000000 ]; then
  say "a 1 GB swap file (the restore test's PostgreSQL next to pg_dump and the AWS CLI)"
  fallocate -l 1G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || printf '/swapfile none swap sw 0 0\n' >>/etc/fstab
fi

say "host firewall: nothing inbound but SSH (rate-limited); the Lightsail firewall narrows it further"
ufw --force default deny incoming >/dev/null
ufw --force default allow outgoing >/dev/null
ufw limit 22/tcp >/dev/null
ufw --force enable >/dev/null

say "systemd: the hourly tick"
install -o root -g root -m 0644 "$HERE/himmih-backup.service" /etc/systemd/system/himmih-backup.service
install -o root -g root -m 0644 "$HERE/himmih-backup.timer" /etc/systemd/system/himmih-backup.timer
systemctl daemon-reload
systemctl enable --now himmih-backup.timer >/dev/null

# ── 6. Self-test (no database connection; the host is not armed yet) ───────────────────────
say "self-test"
ok=0
for attempt in 1 2 3 4 5 6; do
  # IAM is eventually consistent: a key created a minute ago may not work yet.
  if runuser -u himmihbackup -- env HIMMIH_BACKUP_CONFIG=/etc/himmih-backup/backup.env TMPDIR=/var/lib/himmih-backup/tmp \
    /usr/local/bin/himmih-backup selftest; then ok=1; break; fi
  echo "(self-test attempt $attempt failed; retrying in 10 s)"
  sleep 10
done
[ "$ok" = 1 ] || fail "the self-test failed (see above)"

say "done"
echo "public IPv4: $(curl -fsS --max-time 10 https://checkip.amazonaws.com || echo unknown)"
echo "timer:       $(systemctl is-enabled himmih-backup.timer) / next $(systemctl show -p NextElapseUSecRealtime --value himmih-backup.timer)"
echo "armed:       no — the runner will not connect until 'himmih-backup arm' (after the verifier and the allowlist)"
echo "VERIFIER     $(cat /etc/himmih-backup/backup_reader.verifier)"
