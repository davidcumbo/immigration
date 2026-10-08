#!/usr/bin/env node
// The off-site backup, operated from the owner's PC (docs/runbooks/offsite-backup.md).
//
//   node scripts/offsite-backup.mjs render [--out <file>] [--ssh-from <ip>] [--ssh-key <file.pub>] [--account <id>]
//       fills infra/offsite-backup/aws-setup.sh (account, the admin's /32, the admin's SSH public
//       key) into the file the owner uploads to AWS CloudShell
//   node scripts/offsite-backup.mjs provision --handoff <himmih-backup-handoff.json> [--ssh-key <file>] [--keep-handoff]
//       copies infra/offsite-backup/host/ to the backup host over SSH and runs install.sh with the
//       answers derived from the hand-off file; installs the host's AWS key when the hand-off
//       carries one, then shreds the hand-off (unless --keep-handoff). Prints the database
//       password's SCRAM verifier — never a secret.
//   node scripts/offsite-backup.mjs status|probe|arm|run|selftest --host <ip> [--ssh-key <file>]
//       runs that himmih-backup command on the host as its service user
//
// Nothing here talks to Supabase: the role (migration 20261008183000), its verifier and the
// network allowlist are applied as the runbook says, with the tools that already do that.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { isIPv4 } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const INFRA = path.join(REPO_ROOT, 'infra', 'offsite-backup');
export const DEFAULT_ACCOUNT = '550054567263'; // AWS account "HIMMIH TRIP"
export const SUPABASE_REF = 'aqntoiismiwfjnknjhyk';
export const POOLER_HOST = 'aws-1-eu-west-1.pooler.supabase.com';

// Rows the backups leave out (the tables themselves are always dumped), read from production's
// catalog on 2026-10-08: live sessions and one-time credentials — a restore signs everyone in
// again, which is what a restore after an incident should do — and logs/queues rewritten every
// minute. Foreign keys checked: refresh_tokens and mfa_amr_claims reference sessions;
// saml_relay_states references flow_state; nothing durable references any of them.
export const EXCLUDE_TABLE_DATA = [
  'auth.sessions', 'auth.refresh_tokens', 'auth.mfa_amr_claims', 'auth.mfa_challenges',
  'auth.one_time_tokens', 'auth.flow_state', 'auth.saml_relay_states', 'auth.webauthn_challenges',
  'auth.oauth_authorizations', 'cron.job_run_details', 'net._http_response', 'net.http_request_queue',
  'realtime.messages*', 'realtime.subscription',
];
// What the nightly restore test cannot host on a plain PostgreSQL + PostGIS: Supabase's
// pg_cron, pg_net and Vault. Still in every backup; only left out of that test.
export const RESTORE_SKIP_SCHEMAS = ['cron', 'net', 'vault'];
export const RESTORE_SKIP_EXTENSIONS = ['pg_cron', 'pg_net', 'supabase_vault'];

export const HOST_FILES = [
  'install.sh', 'himmih-backup', 'scram_verifier.py', 'himmih-backup.service', 'himmih-backup.timer',
  'backup.env.template', 'ARCHIVE-README.txt', 'supabase-root-2021-ca.crt', 'aws-cli-team.asc', 'age-recipients.txt',
];

const HOME = os.homedir();
const DEFAULT_SSH_KEY = path.join(HOME, '.ssh', 'himmih-backup-lightsail');
const KNOWN_HOSTS = path.join(HOME, '.ssh', 'known_hosts_himmih_backup');

// ── render ────────────────────────────────────────────────────────────────────────────────
export function validateSshPublicKey(text) {
  const line = String(text ?? '').trim();
  if (!/^ssh-rsa [A-Za-z0-9+/]+={0,3}( [A-Za-z0-9._@-]+)?$/.test(line)) {
    throw new Error('the SSH public key must be one "ssh-rsa AAAA… comment" line (Lightsail imports RSA keys only)');
  }
  return line;
}

export function adminCidr(ip) {
  const raw = String(ip ?? '').trim().replace(/\/32$/, '');
  if (!isIPv4(raw)) throw new Error(`${ip}: not an IPv4 address (the backup host is IPv4-only)`);
  if (/^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(raw)) {
    throw new Error(`${raw} is a private address; the firewall needs the PC's PUBLIC IPv4`);
  }
  return `${raw}/32`;
}

export function renderAwsSetup(template, { account, cidr, sshPublicKey, renderedAt = new Date().toISOString().slice(0, 10) }) {
  if (!/^\d{12}$/.test(account)) throw new Error('the account is a 12-digit AWS account id');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(renderedAt)) throw new Error('renderedAt is a YYYY-MM-DD date');
  const filled = template
    .replaceAll('@@ACCOUNT_ID@@', account)
    .replaceAll('@@ADMIN_SSH_CIDR@@', adminCidr(cidr))
    .replaceAll('@@SSH_PUBLIC_KEY@@', validateSshPublicKey(sshPublicKey))
    .replaceAll('@@RENDERED_AT@@', renderedAt);
  // The header comments mention the placeholders by name; only the values must be gone.
  const leftover = filled.split('\n').find((line) => !line.trimStart().startsWith('#') && /@@[A-Z_]+@@/.test(line) && !/case "\$ADMIN_SSH_CIDR/.test(line));
  if (leftover) throw new Error(`unfilled placeholder: ${leftover.trim()}`);
  return filled.replace(/^﻿/, '').replace(/\r\n/g, '\n');
}

async function publicIp(fetchImpl) {
  const res = await fetchImpl('https://checkip.amazonaws.com');
  if (!res.ok) throw new Error(`checkip.amazonaws.com answered ${res.status}`);
  return (await res.text()).trim();
}

// ── provision ─────────────────────────────────────────────────────────────────────────────
export function parseHandoff(text) {
  let h;
  try {
    h = JSON.parse(text);
  } catch {
    throw new Error('the hand-off file is not JSON');
  }
  if (h?.format !== 'himmih-backup-handoff-1') throw new Error('not a himmih-backup hand-off file');
  const need = {
    account: /^\d{12}$/, region: /^[a-z]{2}(-[a-z]+)+-\d$/, bucket: /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/,
    topicArn: /^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+$/, alarmName: /^[A-Za-z0-9._-]+$/,
    instanceName: /^[A-Za-z0-9._-]+$/, runnerUser: /^[A-Za-z0-9._-]+$/,
  };
  for (const [key, re] of Object.entries(need)) {
    if (typeof h[key] !== 'string' || !re.test(h[key])) throw new Error(`hand-off: ${key} is missing or malformed`);
  }
  if (!isIPv4(h.staticIp ?? '')) throw new Error('hand-off: staticIp is not an IPv4 address');
  const hasKey = h.runnerAccessKeyId !== null && h.runnerAccessKeyId !== undefined;
  if (hasKey && (!/^AKIA[A-Z0-9]{16}$/.test(h.runnerAccessKeyId) || !/^[A-Za-z0-9/+]{40}$/.test(h.runnerSecretAccessKey ?? ''))) {
    throw new Error('hand-off: the runner access key is malformed');
  }
  const hostKeys = h.hostKeys ?? [];
  if (!Array.isArray(hostKeys) || hostKeys.some((k) => typeof k !== 'string' || !HOST_KEY.test(k))) {
    throw new Error('hand-off: hostKeys must be "algorithm base64" SSH host keys');
  }
  return { ...h, hasKey, hostKeys };
}

const HOST_KEY = /^(ssh-ed25519|ecdsa-sha2-nistp(256|384|521)|ssh-rsa) [A-Za-z0-9+/]+=*$/;

// The host keys Lightsail recorded, written into the dedicated known_hosts for that address
// (replacing what was there): from then on every connection is checked strictly.
export function pinHostKeys(ip, hostKeys, file = KNOWN_HOSTS) {
  const others = fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').split('\n').filter((l) => l && !l.startsWith(`${ip} `))
    : [];
  const lines = [...others, ...hostKeys.map((k) => `${ip} ${k}`)];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${lines.join('\n')}\n`, { mode: 0o600 });
}

export function answersFor(handoff) {
  const lines = {
    PGHOST: POOLER_HOST,
    PGUSER: `backup_reader.${SUPABASE_REF}`,
    S3_BUCKET: handoff.bucket,
    S3_REGION: handoff.region,
    SNS_TOPIC_ARN: handoff.topicArn,
    ALARM_NAME: handoff.alarmName,
    BUCKET_OWNER: handoff.account,
    EXCLUDE_TABLE_DATA: EXCLUDE_TABLE_DATA.join(','),
    RESTORE_SKIP_SCHEMAS: RESTORE_SKIP_SCHEMAS.join(','),
    RESTORE_SKIP_EXTENSIONS: RESTORE_SKIP_EXTENSIONS.join(','),
  };
  return `${Object.entries(lines).map(([k, v]) => `${k}=${v}`).join('\n')}\n`;
}

export function credentialsFor(handoff) {
  if (!handoff.hasKey) return null;
  return `[default]\naws_access_key_id = ${handoff.runnerAccessKeyId}\naws_secret_access_key = ${handoff.runnerSecretAccessKey}\n`;
}

// Overwrite, then unlink: the hand-off holds the host's AWS secret.
export function shred(file) {
  try {
    const size = fs.statSync(file).size;
    const fd = fs.openSync(file, 'r+');
    fs.writeSync(fd, randomBytes(Math.max(size, 1)), 0, Math.max(size, 1), 0);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

// strict: the host key must already be in KNOWN_HOSTS (pinned by provision). Trust on first use
// only for a provision whose hand-off carried no host keys.
// The known_hosts value is QUOTED: ssh splits UserKnownHostsFile on whitespace, and this PC's
// home is "C:\Users\Dav HUSTLER" — unquoted, ssh would read "C:\Users\Dav" and a relative
// "HUSTLER\…" and every strict connection would fail. (-i takes its own argv slot: no splitting.)
export function sshArgs(key, { strict = true, knownHosts = KNOWN_HOSTS } = {}) {
  return ['-i', key, '-o', 'IdentitiesOnly=yes', '-o', `UserKnownHostsFile="${knownHosts}"`,
    '-o', `StrictHostKeyChecking=${strict ? 'yes' : 'accept-new'}`, '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20'];
}

function run(cmd, args, io, { capture = false } = {}) {
  const r = (io.spawn ?? spawnSync)(cmd, args, { stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit', encoding: 'utf8' });
  if (r.error) throw r.error;
  return r;
}

export function provision({ handoffFile, sshKey = DEFAULT_SSH_KEY, keepHandoff = false }, io = {}) {
  const out = io.stdout ?? ((line) => process.stdout.write(`${line}\n`));
  const handoff = parseHandoff(fs.readFileSync(handoffFile, 'utf8'));
  const host = `ubuntu@${handoff.staticIp}`;
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'himmih-backup-'));
  try {
    for (const f of HOST_FILES) {
      const body = fs.readFileSync(path.join(INFRA, 'host', f));
      // Text files go to Linux: LF only, no BOM (the CA and the key are text too).
      const text = body.toString('utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
      fs.writeFileSync(path.join(stage, f), text);
    }
    fs.writeFileSync(path.join(stage, 'answers.env'), answersFor(handoff));
    const creds = credentialsFor(handoff);
    if (creds) fs.writeFileSync(path.join(stage, 'aws-credentials'), creds, { mode: 0o600 });

    const remote = '/tmp/himmih-backup-install';
    const pinned = handoff.hostKeys.length > 0;
    if (pinned) {
      pinHostKeys(handoff.staticIp, handoff.hostKeys, io.knownHosts ?? KNOWN_HOSTS);
      out(`== host keys pinned from Lightsail (${handoff.hostKeys.length}); SSH is strict`);
    } else {
      out('== WARNING: the hand-off carries no host keys; this first connection trusts the key it sees');
    }
    const ssh = sshArgs(sshKey, { strict: pinned, knownHosts: io.knownHosts ?? KNOWN_HOSTS });
    out(`== ${host}: staging ${HOST_FILES.length} files${creds ? ' + the AWS key' : ''}`);
    let r = run('ssh', [...ssh, host, `rm -rf ${remote} && mkdir -m 700 ${remote}`], io);
    if (r.status !== 0) throw new Error(`ssh to ${host} failed (exit ${r.status}) — is the Lightsail firewall open to this PC's IP? (a host-key mismatch also ends here)`);
    const files = fs.readdirSync(stage).map((f) => path.join(stage, f));
    r = run('scp', [...ssh, '-q', ...files, `${host}:${remote}/`], io);
    if (r.status !== 0) throw new Error(`scp failed (exit ${r.status})`);
    out('== install.sh (output follows)');
    const installCmd = `sudo bash ${remote}/install.sh --answers ${remote}/answers.env${creds ? ` --aws-credentials ${remote}/aws-credentials` : ''}; rc=$?; sudo rm -rf ${remote}; exit $rc`;
    r = run('ssh', [...ssh, host, installCmd], io, { capture: true });
    process.stdout.write(r.stdout ?? '');
    process.stderr.write(r.stderr ?? '');
    if (r.status !== 0) throw new Error(`install.sh failed (exit ${r.status})`);
    const verifier = /^VERIFIER\s+(SCRAM-SHA-256\$\d+:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+)\s*$/m.exec(r.stdout ?? '')?.[1];
    if (!verifier) throw new Error('install.sh did not print the verifier');
    out('');
    out('Next (runbook "Arm"): apply migration 20261008183000, then as postgres:');
    out(`  alter role backup_reader password '${verifier}';`);
    out(`and add ${handoff.staticIp}/32 to the Supabase allowlist next to the entries already there.`);
    if (!keepHandoff && handoff.hasKey) {
      shred(handoffFile);
      out(`Shredded ${handoffFile} (it held the host's AWS secret).`);
    }
    return { verifier, staticIp: handoff.staticIp };
  } finally {
    for (const f of fs.readdirSync(stage)) {
      const p = path.join(stage, f);
      if (f === 'aws-credentials') shred(p);
    }
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

export function remote(command, { host, sshKey = DEFAULT_SSH_KEY }, io = {}) {
  if (!isIPv4(host ?? '')) throw new Error('--host <the backup host static IPv4> is required');
  if (!['status', 'probe', 'arm', 'run', 'selftest'].includes(command)) throw new Error(`unknown command ${command}`);
  const cmd = `sudo runuser -u himmihbackup -- env HIMMIH_BACKUP_CONFIG=/etc/himmih-backup/backup.env TMPDIR=/var/lib/himmih-backup/tmp /usr/local/bin/himmih-backup ${command}`;
  return run('ssh', [...sshArgs(sshKey), `ubuntu@${host}`, cmd], io).status ?? 1;
}

// ── CLI ───────────────────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (!a.startsWith('--')) throw new Error(`unexpected argument ${a}`);
    const key = a.slice(2);
    if (key === 'keep-handoff') { opts.keepHandoff = true; continue; }
    if (rest[i + 1] === undefined) throw new Error(`${a} needs a value`);
    opts[key.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = rest[++i];
  }
  return { command, opts };
}

export async function main(argv, io = {}) {
  const out = io.stdout ?? ((line) => process.stdout.write(`${line}\n`));
  const err = io.stderr ?? ((line) => process.stderr.write(`${line}\n`));
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (e) {
    err(e.message);
    return 2;
  }
  const { command, opts } = parsed;
  try {
    if (command === 'render') {
      const template = fs.readFileSync(path.join(INFRA, 'aws-setup.sh'), 'utf8');
      const sshPublicKey = fs.readFileSync(opts.sshKey ?? `${DEFAULT_SSH_KEY}.pub`, 'utf8');
      const cidr = opts.sshFrom ?? (await publicIp(io.fetch ?? globalThis.fetch));
      const text = renderAwsSetup(template, { account: opts.account ?? DEFAULT_ACCOUNT, cidr, sshPublicKey });
      const file = opts.out ?? path.join(HOME, 'Documents', 'HIMMIH-copias-de-seguranca', 'himmih-backup-aws.sh');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      out(`wrote ${file} (SSH allowed from ${adminCidr(cidr)})`);
      return 0;
    }
    if (command === 'provision') {
      if (!opts.handoff) throw new Error('provision needs --handoff <file>');
      provision({ handoffFile: opts.handoff, sshKey: opts.sshKey, keepHandoff: opts.keepHandoff }, io);
      return 0;
    }
    if (['status', 'probe', 'arm', 'run', 'selftest'].includes(command)) {
      return remote(command, { host: opts.host, sshKey: opts.sshKey }, io);
    }
    err('usage: offsite-backup.mjs render | provision --handoff <file> | status|probe|arm|run|selftest --host <ip>');
    return 2;
  } catch (e) {
    err(`offsite-backup: ${e.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
