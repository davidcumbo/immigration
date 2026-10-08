#!/usr/bin/env bash
# HIMMIH — cópia de segurança externa: a parte da AWS. Corre no AWS CloudShell, uma vez.
# (docs/runbooks/offsite-backup.md; this file is a TEMPLATE — scripts/offsite-backup.mjs fills the
# @@…@@ values and writes the copy the owner uploads.)
#
#   bash himmih-backup-aws.sh                 cria (ou confirma) tudo; pode correr de novo sem estragar nada
#   bash himmih-backup-aws.sh --rotate-key    cria uma chave nova para o servidor (a antiga continua até ser apagada)
#   bash himmih-backup-aws.sh --forget        apaga deste CloudShell o ficheiro de entrega, se ficou
#
# Creates, in eu-west-3 (Paris), and re-asserts on every run:
#   S3 bucket   private, versioned, TLS-only, lifecycle (daily 35 d, monthly 400 d, old versions 30 d),
#               and a policy that refuses any write that could replace an existing object
#   SNS topic   the alert emails (the owner confirms the subscription by email)
#   IAM user    himmih-backup-runner: PutObject on daily/ and monthly/ only, the metric, the topic,
#               turning the alarm's actions on — and only from the backup host's static IP
#   CloudWatch  alarm himmih-backup-stale: emails when no backup for 30 h or the host goes silent
#   Lightsail   instance himmih-backup (Ubuntu 24.04, 1 GB, IPv4 only), static IP, firewall:
#               SSH only from the admin's address and Lightsail's browser SSH
# and leaves ONE file to download (the host's AWS key + the facts), deleted once downloaded.
set -euo pipefail
export AWS_PAGER=""
umask 077

readonly REGION=eu-west-3
export AWS_REGION="$REGION" AWS_DEFAULT_REGION="$REGION"
readonly EXPECTED_ACCOUNT='@@ACCOUNT_ID@@'
readonly ADMIN_SSH_CIDR='@@ADMIN_SSH_CIDR@@'
readonly SSH_PUBLIC_KEY='@@SSH_PUBLIC_KEY@@'
readonly RENDERED_AT='@@RENDERED_AT@@'   # when this file was prepared (the admin IP is from then)
readonly BUCKET_PREFIX=himmih-db-backup
readonly TOPIC=himmih-backup-alerts
readonly ALARM=himmih-backup-stale
readonly NAMESPACE=HIMMIH/Backup
readonly METRIC=BackupAgeHours
readonly RUNNER_USER=himmih-backup-runner
readonly RUNNER_POLICY=himmih-backup-put-only
readonly KEY_PAIR=himmih-backup-key
readonly INSTANCE=himmih-backup
readonly STATIC_IP=himmih-backup-ip
readonly HANDOFF="$HOME/himmih-backup-handoff.json"
POLL="${HIMMIH_SETUP_POLL_SECONDS:-10}"   # seconds between polls (tests set 0)
[[ "$POLL" =~ ^[0-9]{1,3}$ ]] || POLL=10

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
ok() { printf '   ok  %s\n' "$*"; }
fail() { trap - ERR; printf '\n\033[1mPAROU:\033[0m %s\n\nNada foi apagado. Corrija (ou mostre esta mensagem ao Claude) e corra o script de novo.\n' "$*" >&2; exit 1; }
trap 'printf "\n\033[1mPAROU\033[0m na linha %s (o erro da AWS está logo acima). Nada foi apagado: mostre isto ao Claude ou corra o script de novo.\n" "$LINENO" >&2' ERR
aws_() { aws --region "$REGION" --no-cli-pager "$@"; }
# aws_try <out var> <command…> — runs it, keeps stdout+stderr, never aborts the script.
out=''
aws_try() { local __var="$1"; shift; local __out __rc=0; __out="$(aws --region "$REGION" --no-cli-pager "$@" 2>&1)" || __rc=$?; printf -v "$__var" '%s' "$__out"; return "$__rc"; }

MODE=setup
case "${1:-}" in
  '') ;;
  --rotate-key) MODE=rotate ;;
  --forget) MODE=forget ;;
  *) fail "opção desconhecida: $1" ;;
esac

if [ "$MODE" = forget ]; then
  if [ -e "$HANDOFF" ]; then shred -u "$HANDOFF" 2>/dev/null || rm -f "$HANDOFF"; echo "Apagado: $HANDOFF"; else echo "Não havia nada para apagar."; fi
  exit 0
fi

case "$ADMIN_SSH_CIDR$SSH_PUBLIC_KEY$EXPECTED_ACCOUNT$RENDERED_AT" in *'@@'*) fail "este é o modelo, não o ficheiro preparado: peça ao Claude o ficheiro himmih-backup-aws.sh" ;; esac
[[ "$ADMIN_SSH_CIDR" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}/32$ ]] || fail "ADMIN_SSH_CIDR inválido"
[[ "$SSH_PUBLIC_KEY" =~ ^ssh-rsa\ [A-Za-z0-9+/]+=*(\ [A-Za-z0-9._@-]+)?$ ]] || fail "SSH_PUBLIC_KEY inválida"

# ── 0. Who and where ────────────────────────────────────────────────────────────────────────
say "Conta e ferramentas"
command -v aws >/dev/null || fail "o comando aws não existe aqui — isto tem de correr no AWS CloudShell"
ACCOUNT="$(aws_ sts get-caller-identity --query Account --output text)" || fail "não consegui ler a conta AWS"
[ "$ACCOUNT" = "$EXPECTED_ACCOUNT" ] || fail "esta é a conta $ACCOUNT; o sistema é para a conta $EXPECTED_ACCOUNT (HIMMIH TRIP). Entre na conta certa."
CLI_VERSION="$(aws --version 2>&1 | sed -nE 's#^aws-cli/([0-9.]+).*#\1#p')"
ok "conta $ACCOUNT, região $REGION, aws-cli $CLI_VERSION"
ok "ficheiro preparado em $RENDERED_AT para o IP de administração $ADMIN_SSH_CIDR"
version_ge() { [ "$(printf '%s\n%s\n' "$2" "$1" | sort -V | head -n 1)" = "$2" ]; }

# ── 1. The bucket ───────────────────────────────────────────────────────────────────────────
say "Bucket S3 (privado, com versões, só HTTPS, sem substituições)"
REGIONAL_BUCKET="$BUCKET_PREFIX-$ACCOUNT-$REGION-an"
GLOBAL_BUCKET="$BUCKET_PREFIX-$ACCOUNT-$REGION"
bucket_exists() { aws_ s3api head-bucket --bucket "$1" --expected-bucket-owner "$ACCOUNT" >/dev/null 2>&1; }
if bucket_exists "$REGIONAL_BUCKET"; then
  BUCKET="$REGIONAL_BUCKET"
elif bucket_exists "$GLOBAL_BUCKET"; then
  BUCKET="$GLOBAL_BUCKET"
elif version_ge "$CLI_VERSION" 2.34.8; then
  # The account's own namespace: a name nobody else can ever take.
  BUCKET="$REGIONAL_BUCKET"
  aws_try out s3api create-bucket --bucket "$BUCKET" --bucket-namespace account-regional \
    --create-bucket-configuration "LocationConstraint=$REGION" ||
    { printf '%s' "$out" | grep -q BucketAlreadyOwnedByYou || fail "criar o bucket: $out"; }
else
  BUCKET="$GLOBAL_BUCKET"
  aws_try out s3api create-bucket --bucket "$BUCKET" --create-bucket-configuration "LocationConstraint=$REGION" ||
    { printf '%s' "$out" | grep -q BucketAlreadyOwnedByYou || fail "criar o bucket: $out"; }
fi
aws_ s3api put-public-access-block --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT" \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws_ s3api put-bucket-ownership-controls --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT" \
  --ownership-controls 'Rules=[{ObjectOwnership=BucketOwnerEnforced}]'
aws_ s3api put-bucket-versioning --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT" --versioning-configuration Status=Enabled
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# Daily copies are listed for 35 days and recoverable as old versions for 30 more; monthly ones
# for 400 (+30). Lifecycle "Days" round up to the next midnight UTC.
DAILY_RULE='{"ID":"daily-35d","Status":"Enabled","Filter":{"Prefix":"daily/"},"Expiration":{"Days":35},"NoncurrentVersionExpiration":{"NoncurrentDays":30},"AbortIncompleteMultipartUpload":{"DaysAfterInitiation":1}}'
MONTHLY_RULE='{"ID":"monthly-400d","Status":"Enabled","Filter":{"Prefix":"monthly/"},"Expiration":{"Days":400},"NoncurrentVersionExpiration":{"NoncurrentDays":30},"AbortIncompleteMultipartUpload":{"DaysAfterInitiation":1}}'
MARKER_RULE='{"ID":"expired-delete-markers","Status":"Enabled","Filter":{"Prefix":""},"Expiration":{"ExpiredObjectDeleteMarker":true}}'
printf '{"Rules":[%s,%s,%s]}\n' "$DAILY_RULE" "$MONTHLY_RULE" "$MARKER_RULE" >"$work/lifecycle.json"
printf '{"Rules":[%s,%s]}\n' "$DAILY_RULE" "$MONTHLY_RULE" >"$work/lifecycle-basic.json"
if ! aws_try out s3api put-bucket-lifecycle-configuration --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT" \
  --lifecycle-configuration "file://$work/lifecycle.json"; then
  # The third rule only tidies delete markers sooner; the first two do it on their own.
  printf '   (a regra de limpeza de marcadores foi recusada: %s — continuo sem ela)\n' "$(printf '%s' "$out" | tail -n 1)"
  aws_ s3api put-bucket-lifecycle-configuration --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT" \
    --lifecycle-configuration "file://$work/lifecycle-basic.json"
fi
cat >"$work/bucket-policy.json" <<JSON
{"Version":"2012-10-17","Statement":[
 {"Sid":"RestrictToTLSRequestsOnly","Effect":"Deny","Principal":"*","Action":"s3:*",
  "Resource":["arn:aws:s3:::$BUCKET","arn:aws:s3:::$BUCKET/*"],"Condition":{"Bool":{"aws:SecureTransport":"false"}}},
 {"Sid":"DenyObjectWritesWithoutIfNoneMatch","Effect":"Deny","Principal":"*","Action":"s3:PutObject",
  "Resource":"arn:aws:s3:::$BUCKET/*","Condition":{"Null":{"s3:if-none-match":"true"},"Bool":{"s3:ObjectCreationOperation":"true"}}},
 {"Sid":"DenyPostAndPresignedObjectWrites","Effect":"Deny","Principal":"*","Action":"s3:PutObject",
  "Resource":"arn:aws:s3:::$BUCKET/*","Condition":{"StringNotEquals":{"s3:authType":"REST-HEADER"}}}
]}
JSON
aws_ s3api put-bucket-policy --bucket "$BUCKET" --expected-bucket-owner "$ACCOUNT" --policy "file://$work/bucket-policy.json"
[ "$(aws_ s3api get-bucket-versioning --bucket "$BUCKET" --query Status --output text)" = Enabled ] || fail "o bucket não ficou com versões"
[ "$(aws_ s3api get-bucket-policy-status --bucket "$BUCKET" --query PolicyStatus.IsPublic --output text)" = False ] || fail "o bucket ficou público"
ok "s3://$BUCKET (privado, versões, ciclo de vida, só HTTPS, sem substituições)"

# ── 2. Alerts ───────────────────────────────────────────────────────────────────────────────
say "Alertas por email (SNS)"
TOPIC_ARN="$(aws_ sns create-topic --name "$TOPIC" --query TopicArn --output text)"
subscribed="$(aws_ sns list-subscriptions-by-topic --topic-arn "$TOPIC_ARN" --query "Subscriptions[?Protocol=='email'].Endpoint" --output text)"
if [ -z "$subscribed" ] || [ "$subscribed" = None ]; then
  email=''
  while ! [[ "$email" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]]; do
    read -r -p "   Email que recebe os alertas das cópias: " email
  done
  aws_ sns subscribe --topic-arn "$TOPIC_ARN" --protocol email --notification-endpoint "$email" >/dev/null
  ok "pedido de subscrição enviado para $email — ABRA esse email e carregue em \"Confirm subscription\""
else
  ok "já subscrito: $subscribed"
fi

# ── 3. The host ─────────────────────────────────────────────────────────────────────────────
say "Servidor Lightsail (Ubuntu 24.04, só IPv4)"
printf '%s\n' "$SSH_PUBLIC_KEY" >"$work/admin.pub"
if ! aws_ lightsail get-key-pair --key-pair-name "$KEY_PAIR" >/dev/null 2>&1; then
  aws_ lightsail import-key-pair --key-pair-name "$KEY_PAIR" --public-key-base64 "file://$work/admin.pub" >/dev/null
fi
ok "chave SSH do administrador: $KEY_PAIR"
INSTANCE_EXISTED=1
if ! aws_ lightsail get-instance --instance-name "$INSTANCE" >/dev/null 2>&1; then
  INSTANCE_EXISTED=0
  zone="$(aws_ lightsail get-regions --include-availability-zones --query "regions[?name=='$REGION'].availabilityZones[].zoneName" --output text | tr '\t' '\n' | sort | head -n 1)"
  [ -n "$zone" ] || fail "não encontrei zonas do Lightsail em $REGION"
  blueprint="$(aws_ lightsail get-blueprints --query "blueprints[?isActive && platform=='LINUX_UNIX' && starts_with(blueprintId, 'ubuntu_24')].blueprintId" --output text | tr '\t' '\n' | grep -v '^$' || true)"
  [ "$(printf '%s\n' "$blueprint" | grep -c .)" = 1 ] || fail "esperava uma imagem Ubuntu 24.04, encontrei: ${blueprint:-nenhuma}"
  # --output json: GetBundles is paginated, and with --output text the CLI applies --query to
  # each page separately (a page without a match would add a "None" line). JSON queries the
  # merged result once; it comes back as ["id", price, ram], flattened here to "id,price,ram".
  bundle="$(aws_ lightsail get-bundles --query "sort_by(bundles[?isActive && publicIpv4AddressCount==\`1\` && ramSizeInGb >= \`1\` && contains(supportedPlatforms, 'LINUX_UNIX')], &price)[0].[bundleId,price,ramSizeInGb]" --output json |
    tr -d ' \t\r\n"[]')"
  bundle_id="${bundle%%,*}"
  [[ "$bundle_id" =~ ^[a-z0-9_]+$ ]] && [ "$bundle_id" != null ] || fail "não encontrei um plano Lightsail com 1 GB e IPv4 ($bundle)"
  ok "a criar $INSTANCE em $zone, imagem $blueprint, plano $bundle_id (USD $(printf '%s' "$bundle" | cut -d, -f2)/mês, $(printf '%s' "$bundle" | cut -d, -f3) GB)"
  aws_ lightsail create-instances --instance-names "$INSTANCE" --availability-zone "$zone" --blueprint-id "$blueprint" \
    --bundle-id "$bundle_id" --key-pair-name "$KEY_PAIR" --ip-address-type ipv4 \
    --tags key=project,value=himmih-backup >/dev/null
fi
state=unknown
for _ in $(seq 1 60); do
  state="$(aws_ lightsail get-instance-state --instance-name "$INSTANCE" --query state.name --output text 2>/dev/null || echo unknown)"
  [ "$state" = running ] && break
  if [ "$state" = stopped ]; then aws_ lightsail start-instance --instance-name "$INSTANCE" >/dev/null; fi
  sleep "$POLL"
done
[ "$state" = running ] || fail "o servidor não arrancou em 10 minutos (estado: $state)"
ok "$INSTANCE está a correr"
if ! aws_ lightsail get-static-ip --static-ip-name "$STATIC_IP" >/dev/null 2>&1; then
  aws_ lightsail allocate-static-ip --static-ip-name "$STATIC_IP" >/dev/null
fi
attached="$(aws_ lightsail get-static-ip --static-ip-name "$STATIC_IP" --query staticIp.attachedTo --output text)"
if [ "$attached" != "$INSTANCE" ]; then
  [ "$attached" = None ] || [ -z "$attached" ] || fail "o IP fixo $STATIC_IP está ligado a outro servidor ($attached)"
  aws_ lightsail attach-static-ip --static-ip-name "$STATIC_IP" --instance-name "$INSTANCE" >/dev/null
fi
HOST_IP="$(aws_ lightsail get-static-ip --static-ip-name "$STATIC_IP" --query staticIp.ipAddress --output text)"
[[ "$HOST_IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || fail "não consegui ler o IP fixo"
ok "IP fixo $HOST_IP"
# The host's SSH keys, as Lightsail itself recorded them: the admin's first SSH connection is
# then verified, not trusted on first use. --query keeps ONLY the host keys: the same call also
# returns a temporary private key, which must never be printed. Lightsail records the keys a
# little after boot, hence the retries; without them the admin falls back to trust-on-first-use.
HOST_KEYS=()
for _ in $(seq 1 18); do
  raw="$(aws_ lightsail get-instance-access-details --instance-name "$INSTANCE" --protocol ssh \
    --query 'accessDetails.hostKeys[].[algorithm,publicKey]' --output text 2>/dev/null || true)"
  while IFS=$'\t' read -r alg key; do
    key="${key#"$alg "}"
    if [[ "$alg" =~ ^(ssh-ed25519|ecdsa-sha2-nistp(256|384|521)|ssh-rsa)$ && "$key" =~ ^[A-Za-z0-9+/]+=*$ ]]; then
      HOST_KEYS+=("$alg $key")
    fi
  done <<<"$raw"
  [ "${#HOST_KEYS[@]}" -gt 0 ] && break
  sleep "$POLL"
done
if [ "${#HOST_KEYS[@]}" -gt 0 ]; then ok "chaves SSH do servidor registadas pelo Lightsail: ${#HOST_KEYS[@]}"
else printf '   (o Lightsail ainda não publicou as chaves SSH do servidor; a primeira ligação do Claude confia nelas)\n'; fi
# The whole firewall in one call (it REPLACES every rule, which also closes the default HTTP).
# On a re-run the SSH rule is reset to THIS file's admin address: if the admin PC's IP changed
# since the file was prepared, say so before replacing a rule someone may have fixed by hand.
if [ "$INSTANCE_EXISTED" = 1 ]; then
  current_ssh="$(aws_ lightsail get-instance-port-states --instance-name "$INSTANCE" \
    --query 'portStates[?fromPort==`22` && state==`open`].cidrs[]' --output json | tr -d ' \t\r\n"[]')"
  if [ -n "$current_ssh" ] && [ "$current_ssh" != "$ADMIN_SSH_CIDR" ]; then
    printf '   ATENÇÃO: o SSH do servidor estava aberto para %s; passa para %s (o IP para que este ficheiro foi\n' "$current_ssh" "$ADMIN_SSH_CIDR"
    printf '   preparado em %s). Se o IP do computador do Claude mudou, peça-lhe um ficheiro novo.\n' "$RENDERED_AT"
  fi
fi
aws_ lightsail put-instance-public-ports --instance-name "$INSTANCE" \
  --port-infos "[{\"fromPort\":22,\"toPort\":22,\"protocol\":\"tcp\",\"cidrs\":[\"$ADMIN_SSH_CIDR\"],\"cidrListAliases\":[\"lightsail-connect\"]}]" >/dev/null
# Read back what is really open, as one normalised JSON line (no whitespace, absent lists as []).
ports="$(aws_ lightsail get-instance-port-states --instance-name "$INSTANCE" \
  --query 'portStates[?state==`open`].{from:fromPort,to:toPort,protocol:protocol,cidrs:cidrs,v6:ipv6Cidrs,aliases:cidrListAliases}' \
  --output json | tr -d ' \t\r\n' | sed 's/:null/:[]/g')"
expected="[{\"from\":22,\"to\":22,\"protocol\":\"tcp\",\"cidrs\":[\"$ADMIN_SSH_CIDR\"],\"v6\":[],\"aliases\":[\"lightsail-connect\"]}]"
[ "$ports" = "$expected" ] || fail "a firewall não ficou como devia: $ports"
[ "$(aws_ lightsail get-instance --instance-name "$INSTANCE" --query instance.ipAddressType --output text)" = ipv4 ] ||
  fail "o servidor não é só IPv4"
ok "firewall: só SSH, de $ADMIN_SSH_CIDR e do SSH do browser do Lightsail; sem IPv6"

# ── 4. The host's AWS identity: write-only, from the host's address only ──────────────────
say "Utilizador IAM do servidor (só escreve cópias novas, só a partir de $HOST_IP)"
aws iam get-user --user-name "$RUNNER_USER" >/dev/null 2>&1 || aws iam create-user --user-name "$RUNNER_USER" >/dev/null
cat >"$work/runner-policy.json" <<JSON
{"Version":"2012-10-17","Statement":[
 {"Sid":"WriteNewBackupObjectsOnly","Effect":"Allow","Action":"s3:PutObject",
  "Resource":["arn:aws:s3:::$BUCKET/daily/*","arn:aws:s3:::$BUCKET/monthly/*"],
  "Condition":{"IpAddress":{"aws:SourceIp":"$HOST_IP/32"}}},
 {"Sid":"PublishBackupMetricOnly","Effect":"Allow","Action":"cloudwatch:PutMetricData","Resource":"*",
  "Condition":{"StringEquals":{"cloudwatch:namespace":"$NAMESPACE"},"IpAddress":{"aws:SourceIp":"$HOST_IP/32"}}},
 {"Sid":"TurnOnTheStaleBackupAlarm","Effect":"Allow","Action":"cloudwatch:EnableAlarmActions",
  "Resource":"arn:aws:cloudwatch:$REGION:$ACCOUNT:alarm:$ALARM","Condition":{"IpAddress":{"aws:SourceIp":"$HOST_IP/32"}}},
 {"Sid":"PublishToBackupTopicOnly","Effect":"Allow","Action":"sns:Publish","Resource":"$TOPIC_ARN",
  "Condition":{"IpAddress":{"aws:SourceIp":"$HOST_IP/32"}}}
]}
JSON
aws iam put-user-policy --user-name "$RUNNER_USER" --policy-name "$RUNNER_POLICY" --policy-document "file://$work/runner-policy.json"
ok "política $RUNNER_POLICY (PutObject, métrica, alarme, alertas — nada de ler nem apagar)"
key_count="$(aws iam list-access-keys --user-name "$RUNNER_USER" --query 'length(AccessKeyMetadata)' --output text)"
NEW_KEY_ID=''
NEW_KEY_SECRET=''
if [ "$key_count" = 0 ] || [ "$MODE" = rotate ]; then
  [ "$key_count" -lt 2 ] || fail "o utilizador já tem 2 chaves (o máximo). Apague a mais antiga na consola IAM ($RUNNER_USER → Security credentials) e corra de novo."
  read -r NEW_KEY_ID NEW_KEY_SECRET < <(aws iam create-access-key --user-name "$RUNNER_USER" --query 'AccessKey.[AccessKeyId,SecretAccessKey]' --output text)
  [[ "$NEW_KEY_ID" =~ ^AKIA[A-Z0-9]{16}$ ]] || fail "não consegui criar a chave"
  ok "chave nova criada para o servidor: $NEW_KEY_ID"
else
  ok "o servidor já tem chave ($key_count); para criar outra: bash $0 --rotate-key"
fi

# ── 5. The alarm ────────────────────────────────────────────────────────────────────────────
say "Alarme: \"sem cópia há 30 horas, ou servidor calado\""
actions=--no-actions-enabled
existing="$(aws_ cloudwatch describe-alarms --alarm-names "$ALARM" --query 'MetricAlarms[0].ActionsEnabled' --output text 2>/dev/null || true)"
[ "$existing" = True ] && actions=--actions-enabled
aws_ cloudwatch put-metric-alarm --alarm-name "$ALARM" \
  --alarm-description "HIMMIH: não há cópia de segurança nova há mais de 30 horas, ou o servidor de cópias deixou de dar sinal. Mostre este email ao Claude." \
  --namespace "$NAMESPACE" --metric-name "$METRIC" --statistic Maximum --period 3600 \
  --evaluation-periods 3 --datapoints-to-alarm 2 --threshold 30 --comparison-operator GreaterThanThreshold \
  --treat-missing-data breaching --alarm-actions "$TOPIC_ARN" --ok-actions "$TOPIC_ARN" "$actions"
ok "$ALARM (fica mudo até à primeira cópia boa; depois é o servidor que o liga)"

# ── 6. The hand-off ─────────────────────────────────────────────────────────────────────────
say "Entrega"
{
  printf '{\n'
  printf '  "format": "himmih-backup-handoff-1",\n'
  printf '  "account": "%s",\n  "region": "%s",\n  "bucket": "%s",\n' "$ACCOUNT" "$REGION" "$BUCKET"
  printf '  "topicArn": "%s",\n  "alarmName": "%s",\n  "metricNamespace": "%s",\n  "metricName": "%s",\n' "$TOPIC_ARN" "$ALARM" "$NAMESPACE" "$METRIC"
  printf '  "instanceName": "%s",\n  "staticIp": "%s",\n  "runnerUser": "%s",\n' "$INSTANCE" "$HOST_IP" "$RUNNER_USER"
  printf '  "hostKeys": ['
  for i in "${!HOST_KEYS[@]}"; do [ "$i" = 0 ] || printf ', '; printf '"%s"' "${HOST_KEYS[$i]}"; done
  printf '],\n'
  if [ -n "$NEW_KEY_ID" ]; then
    printf '  "runnerAccessKeyId": "%s",\n  "runnerSecretAccessKey": "%s"\n' "$NEW_KEY_ID" "$NEW_KEY_SECRET"
  else
    printf '  "runnerAccessKeyId": null,\n  "runnerSecretAccessKey": null\n'
  fi
  printf '}\n'
} >"$HANDOFF"
chmod 600 "$HANDOFF"
unset NEW_KEY_SECRET
# From here on, however this script ends — Enter, Ctrl-C, the tab closed, the session timing
# out — the hand-off (it holds the host's AWS secret) is shredded from CloudShell's home.
trap 'shred -u "$HANDOFF" 2>/dev/null || rm -f "$HANDOFF"; rm -rf "$work"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
cat <<TXT

   Falta UM passo seu:
     1. No CloudShell, menu "Actions" (canto superior direito) → "Download file".
        (Se não vir "Download file": abra o CloudShell num separador próprio — "Open in new browser tab".)
     2. Escreva este caminho e carregue em Download:
          himmih-backup-handoff.json
     3. Guarde-o na pasta Transferências (Downloads) do computador e diga ao Claude: "fiz".

   O ficheiro tem a chave do servidor de cópias. Depois de o descarregar, carregue em Enter
   aqui e eu apago-o deste CloudShell.
TXT
read -r -p "   Já descarreguei (Enter) " _
shred -u "$HANDOFF" 2>/dev/null || rm -f "$HANDOFF"
ok "apagado deste CloudShell"

say "Pronto"
cat <<TXT
   Bucket:   s3://$BUCKET  (Paris)
   Servidor: $INSTANCE  IP fixo $HOST_IP
   Alertas:  confirme a subscrição no email, se ainda não o fez.
   O resto (instalar o servidor, a ligação à base de dados e a primeira cópia) é com o Claude.
TXT
