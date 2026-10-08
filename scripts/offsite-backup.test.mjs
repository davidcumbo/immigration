// The off-site backup: the PC tool, the CloudShell script (against a stateful fake AWS CLI),
// the runner's logic (sourced in bash), the password generator and the role migration's text.
// The full pipeline with real PostgreSQL/age is infra/offsite-backup/test/e2e-local.sh.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  EXCLUDE_TABLE_DATA, HOST_FILES, INFRA, RESTORE_SKIP_EXTENSIONS, RESTORE_SKIP_SCHEMAS,
  adminCidr, answersFor, credentialsFor, parseHandoff, pinHostKeys, renderAwsSetup, shred, sshArgs, validateSshPublicKey,
} from './offsite-backup.mjs';

const BASH = process.platform === 'win32' ? (process.env.BASH_EXE ?? 'C:\\Program Files\\Git\\bin\\bash.exe') : 'bash';
const posix = (p) => p.replaceAll('\\', '/');
// For PATH entries: Git Bash splits PATH on ':', so "C:/x" must become "/c/x" there.
const pathEntry = (p) => (process.platform === 'win32' ? posix(p).replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`) : p);
const RUNNER = posix(path.join(INFRA, 'host', 'himmih-backup'));
const SSH = sshCmd(); // declared before the describe blocks read it (skipIf runs at collection)
const SSH_KEY = `ssh-rsa ${'A'.repeat(370)}= himmih-backup-lightsail`;

// Async on purpose: a long spawnSync blocks the vitest worker, which then misses its RPC deadline.
function bash(script, { env = {}, input, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(BASH, ['-c', script], { env: { ...process.env, ...env }, cwd });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(input ?? '');
  });
}
function tmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// ── render ────────────────────────────────────────────────────────────────────────────────
describe('render: the CloudShell script the owner uploads', () => {
  const template = fs.readFileSync(path.join(INFRA, 'aws-setup.sh'), 'utf8');

  it('fills every placeholder and stays valid bash', async () => {
    const text = renderAwsSetup(template, { account: '550054567263', cidr: '83.223.233.176', sshPublicKey: SSH_KEY });
    const code = text.split('\n').filter((l) => !l.trimStart().startsWith('#'));
    expect(code.join('\n')).not.toMatch(/@@[A-Z_]+@@/);
    expect(text).toContain("readonly ADMIN_SSH_CIDR='83.223.233.176/32'");
    expect(text).toContain("readonly EXPECTED_ACCOUNT='550054567263'");
    const dir = tmp('render-');
    fs.writeFileSync(path.join(dir, 'x.sh'), text);
    expect((await bash(`bash -n "${posix(path.join(dir, 'x.sh'))}"`)).status).toBe(0);
  });

  it('refuses a private, IPv6 or malformed address, a non-RSA key and a bad account', async () => {
    for (const ip of ['10.0.0.1', '192.168.1.5', '172.20.0.1', '127.0.0.1', '2001:db8::1', 'nope']) expect(() => adminCidr(ip)).toThrow();
    expect(adminCidr('83.223.233.176/32')).toBe('83.223.233.176/32');
    expect(() => validateSshPublicKey('ssh-ed25519 AAAAC3Nza himmih')).toThrow(/RSA/);
    expect(() => renderAwsSetup(template, { account: '123', cidr: '83.223.233.176', sshPublicKey: SSH_KEY })).toThrow(/12-digit/);
  });

  it('the unfilled template refuses to run', async () => {
    const r = await bash(`bash "${posix(path.join(INFRA, 'aws-setup.sh'))}"`);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/modelo/);
  });
});

// ── aws-setup.sh against a stateful fake AWS CLI ──────────────────────────────────────────
async function cloudshell({ input = 'owner@example.test\n\n', env = {}, dir, cidr = '83.223.233.176' } = {}) {
  const fake = dir ?? tmp('cloudshell-');
  const bin = path.join(fake, 'bin');
  const home = path.join(fake, 'home');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  fs.copyFileSync(path.join(INFRA, 'test', 'fake-aws-cloudshell'), path.join(bin, 'aws'));
  fs.chmodSync(path.join(bin, 'aws'), 0o755);
  // shred: keep a copy of what the script deletes, so the test can read the hand-off.
  fs.writeFileSync(path.join(bin, 'shred'), '#!/usr/bin/env bash\nfor f in "$@"; do [ -f "$f" ] && cp "$f" "$FAKE_DIR/handoff-copy.json" && rm -f "$f"; done\n');
  fs.chmodSync(path.join(bin, 'shred'), 0o755);
  const script = path.join(fake, 'himmih-backup-aws.sh');
  fs.writeFileSync(script, renderAwsSetup(fs.readFileSync(path.join(INFRA, 'aws-setup.sh'), 'utf8'),
    { account: '550054567263', cidr, sshPublicKey: SSH_KEY, renderedAt: '2026-10-08' }));
  const before = fs.existsSync(path.join(fake, 'calls.log')) ? fs.readFileSync(path.join(fake, 'calls.log'), 'utf8').split('\n').length - 1 : 0;
  const r = await bash(`PATH="${pathEntry(bin)}:$PATH" HOME="${posix(home)}" bash "${posix(script)}"`, { input, env: { FAKE_DIR: posix(fake), HIMMIH_SETUP_POLL_SECONDS: '0', ...env } });
  const calls = fs.existsSync(path.join(fake, 'calls.log')) ? fs.readFileSync(path.join(fake, 'calls.log'), 'utf8').split('\n').slice(before).filter(Boolean) : [];
  const read = (f) => fs.readFileSync(path.join(fake, f), 'utf8');
  return { r, calls, read, dir: fake };
}

// ~60 fake CLI calls per run: seconds on Linux, tens of seconds under Git Bash on Windows.
describe('aws-setup.sh (CloudShell)', { timeout: 180_000 }, () => {
  it('first run: creates everything once, least privilege, firewall verified, hand-off with the key', async () => {
    const { r, calls, read, dir } = await cloudshell();
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toContain('Pronto');
    const bucket = 'himmih-db-backup-550054567263-eu-west-3-an';
    expect(calls.some((c) => c.includes(`s3api create-bucket --bucket ${bucket} --bucket-namespace account-regional`))).toBe(true);

    const policy = JSON.parse(read('bucket-policy.json'));
    const sids = policy.Statement.map((s) => s.Sid);
    expect(sids).toEqual(['RestrictToTLSRequestsOnly', 'DenyObjectWritesWithoutIfNoneMatch', 'DenyPostAndPresignedObjectWrites']);
    expect(policy.Statement.every((s) => s.Effect === 'Deny')).toBe(true);
    expect(policy.Statement[1].Condition).toEqual({ Null: { 's3:if-none-match': 'true' }, Bool: { 's3:ObjectCreationOperation': 'true' } });
    expect(JSON.stringify(policy)).toContain(`arn:aws:s3:::${bucket}/*`);

    const lifecycle = JSON.parse(read('lifecycle.json'));
    expect(lifecycle.Rules.map((x) => [x.ID, x.Expiration])).toEqual([
      ['daily-35d', { Days: 35 }], ['monthly-400d', { Days: 400 }], ['expired-delete-markers', { ExpiredObjectDeleteMarker: true }]]);
    expect(lifecycle.Rules[0].NoncurrentVersionExpiration).toEqual({ NoncurrentDays: 30 });

    const instance = read('state/instance');
    expect(instance).toContain('zone=eu-west-3a');
    expect(instance).toContain('bundle=micro_3_0');
    expect(instance).toContain('blueprint=ubuntu_24_04');
    expect(instance).toContain('key=himmih-backup-key');
    expect(instance).toContain('ip=ipv4');

    expect(JSON.parse(read('ports.json'))).toEqual([{ fromPort: 22, toPort: 22, protocol: 'tcp', cidrs: ['83.223.233.176/32'], cidrListAliases: ['lightsail-connect'] }]);

    const runner = JSON.parse(read('runner-policy.json'));
    const actions = runner.Statement.flatMap((s) => [].concat(s.Action)).sort();
    expect(actions).toEqual(['cloudwatch:EnableAlarmActions', 'cloudwatch:PutMetricData', 's3:PutObject', 'sns:Publish']);
    expect(runner.Statement.every((s) => s.Effect === 'Allow' && s.Condition?.IpAddress?.['aws:SourceIp'] === '15.236.10.20/32')).toBe(true);
    expect(runner.Statement.find((s) => s.Action === 's3:PutObject').Resource).toEqual([`arn:aws:s3:::${bucket}/daily/*`, `arn:aws:s3:::${bucket}/monthly/*`]);
    expect(runner.Statement.find((s) => s.Action === 'cloudwatch:PutMetricData').Condition.StringEquals).toEqual({ 'cloudwatch:namespace': 'HIMMIH/Backup' });

    const alarm = read('alarm.args').split('\n');
    const arg = (k) => alarm[alarm.indexOf(k) + 1];
    expect(alarm).toContain('--no-actions-enabled');
    expect([arg('--namespace'), arg('--metric-name'), arg('--statistic'), arg('--period'), arg('--evaluation-periods'),
      arg('--datapoints-to-alarm'), arg('--threshold'), arg('--comparison-operator'), arg('--treat-missing-data')])
      .toEqual(['HIMMIH/Backup', 'BackupAgeHours', 'Maximum', '3600', '3', '2', '30', 'GreaterThanThreshold', 'breaching']);

    const handoff = parseHandoff(read('handoff-copy.json'));
    expect(handoff.hasKey).toBe(true);
    // Host keys as Lightsail recorded them, the algorithm prefix stripped where it was repeated.
    expect(handoff.hostKeys).toEqual([
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFakeHostKeyFakeHostKeyFakeHostKey01',
      'ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYFakeHostKey02==']);
    // The temporary private key that call also returns is never asked for.
    expect(calls.filter((c) => c.includes('get-instance-access-details')).every((c) => c.includes("--query accessDetails.hostKeys[].[algorithm,publicKey]"))).toBe(true);
    expect(handoff).toMatchObject({ bucket, staticIp: '15.236.10.20', alarmName: 'himmih-backup-stale', account: '550054567263' });
    // The hand-off held the secret: once "downloaded" (Enter) it is gone from CloudShell's home.
    expect(fs.existsSync(path.join(dir, 'home', 'himmih-backup-handoff.json'))).toBe(false);
    expect(r.stdout).not.toContain(handoff.runnerSecretAccessKey);
  });

  it('second run: creates nothing new, sends no new subscription, and the hand-off carries no key', async () => {
    const first = await cloudshell();
    expect(first.r.status).toBe(0);
    const second = await cloudshell({ dir: first.dir, input: '\n' });
    expect(second.r.status, second.r.stderr).toBe(0);
    for (const op of ['create-bucket', 'create-instances', 'allocate-static-ip', 'attach-static-ip', 'create-access-key', 'sns subscribe', 'import-key-pair', 'iam create-user']) {
      expect(second.calls.filter((c) => c.includes(op)), op).toEqual([]);
    }
    expect(parseHandoff(second.read('handoff-copy.json')).hasKey).toBe(false);
  });

  it('refuses another AWS account before touching anything', async () => {
    const { r, calls } = await cloudshell({ env: { FAKE_ACCOUNT: '111111111111' } });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/conta 111111111111/);
    expect(calls.some((c) => /create-bucket|create-instances|create-user/.test(c))).toBe(false);
  });

  it('stops when the firewall read-back is not exactly SSH from the admin and Lightsail browser SSH', async () => {
    const { r, calls } = await cloudshell({ env: { FAKE_FAIL: 'open-ports' } });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/firewall/);
    expect(calls.some((c) => c.includes('create-access-key'))).toBe(false);
  });

  it('falls back to the two-rule lifecycle when the delete-marker rule is refused', async () => {
    const { r, read } = await cloudshell({ env: { FAKE_FAIL: 'lifecycle3' } });
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(read('lifecycle.json')).Rules.map((x) => x.ID)).toEqual(['daily-35d', 'monthly-400d']);
  });

  it('an older CLI gets the deterministic global bucket name instead', async () => {
    const { r, calls } = await cloudshell({ env: { FAKE_CLI_VERSION: '2.30.1' } });
    expect(r.status, r.stderr).toBe(0);
    expect(calls.some((c) => c.includes('create-bucket --bucket himmih-db-backup-550054567263-eu-west-3 --create-bucket-configuration'))).toBe(true);
    expect(calls.some((c) => c.includes('--bucket-namespace'))).toBe(false);
  });

  it('a re-run prepared for another admin address says so before replacing the SSH rule', async () => {
    const first = await cloudshell();
    expect(first.r.status).toBe(0);
    const second = await cloudshell({ dir: first.dir, input: '\n', cidr: '198.51.100.7' });
    expect(second.r.status, second.r.stderr).toBe(0);
    expect(second.r.stdout).toMatch(/ATENÇÃO: o SSH do servidor estava aberto para 83\.223\.233\.176\/32; passa para 198\.51\.100\.7\/32/);
    expect(second.r.stdout).toMatch(/ficheiro preparado em 2026-10-08/);
  });

  it('without host keys from Lightsail yet, it still finishes and says the first SSH will trust', async () => {
    const { r, read } = await cloudshell({ env: { FAKE_FAIL: 'no-host-keys' } });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/ainda não publicou as chaves SSH/);
    expect(parseHandoff(read('handoff-copy.json')).hostKeys).toEqual([]);
  });

  it('a run that ends at the download prompt (tab closed, EOF) still shreds the hand-off', async () => {
    const { r, dir } = await cloudshell({ input: 'owner@example.test\n' });
    expect(r.status).not.toBe(0);
    expect(fs.existsSync(path.join(dir, 'home', 'himmih-backup-handoff.json'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'handoff-copy.json'))).toBe(true);
  });
});

// ── hand-off, answers, exclusions ─────────────────────────────────────────────────────────
describe('hand-off and the host answers', () => {
  const base = {
    format: 'himmih-backup-handoff-1', account: '550054567263', region: 'eu-west-3',
    bucket: 'himmih-db-backup-550054567263-eu-west-3-an', topicArn: 'arn:aws:sns:eu-west-3:550054567263:himmih-backup-alerts',
    alarmName: 'himmih-backup-stale', metricNamespace: 'HIMMIH/Backup', metricName: 'BackupAgeHours',
    instanceName: 'himmih-backup', staticIp: '15.236.10.20', runnerUser: 'himmih-backup-runner',
    runnerAccessKeyId: 'AKIAFAKEFAKEFAKE0001', runnerSecretAccessKey: 'a'.repeat(40),
  };

  it('validates the hand-off and writes answers + credentials in the formats install.sh checks', async () => {
    const h = parseHandoff(JSON.stringify(base));
    const answers = answersFor(h);
    expect(answers).toContain('PGHOST=aws-1-eu-west-1.pooler.supabase.com\n');
    expect(answers).toContain('PGUSER=backup_reader.aqntoiismiwfjnknjhyk\n');
    expect(answers).toContain('BUCKET_OWNER=550054567263\n');
    const creds = credentialsFor(h);
    expect(creds).toMatch(/^\[default\]\naws_access_key_id = AKIA[A-Z0-9]{16}\naws_secret_access_key = [A-Za-z0-9/+]{40}\n$/);
    expect(credentialsFor(parseHandoff(JSON.stringify({ ...base, runnerAccessKeyId: null, runnerSecretAccessKey: null })))).toBeNull();
    for (const bad of [{ format: 'x' }, { staticIp: '999.1.1.1' }, { runnerAccessKeyId: 'AKIA123' }, { bucket: 'Bad_Bucket' }]) {
      expect(() => parseHandoff(JSON.stringify({ ...base, ...bad }))).toThrow();
    }
  });

  it('every excluded parent has its children excluded too (production foreign keys, read 2026-10-08)', async () => {
    const fks = [
      ['auth.refresh_tokens', 'auth.sessions'], ['auth.mfa_amr_claims', 'auth.sessions'],
      ['auth.saml_relay_states', 'auth.flow_state'], ['auth.mfa_challenges', 'auth.mfa_factors'],
      ['auth.oauth_authorizations', 'auth.oauth_clients'], ['auth.webauthn_challenges', 'auth.users'],
    ];
    const excluded = new Set(EXCLUDE_TABLE_DATA);
    for (const [child, parent] of fks) {
      if (excluded.has(parent)) expect(excluded.has(child), `${child} references excluded ${parent}`).toBe(true);
    }
    for (const kept of ['auth.users', 'auth.identities', 'auth.mfa_factors', 'public.profiles', 'storage.objects', 'cron.job', 'vault.secrets']) {
      expect(excluded.has(kept), kept).toBe(false);
    }
    for (const p of EXCLUDE_TABLE_DATA) expect(p).toMatch(/^[a-z_][a-z0-9_]*\.[a-z0-9_*]+$/);
    expect(RESTORE_SKIP_SCHEMAS).toEqual(['cron', 'net', 'vault']);
    expect(RESTORE_SKIP_EXTENSIONS).toEqual(['pg_cron', 'pg_net', 'supabase_vault']);
  });

  it('every host file exists and install.sh installs it', async () => {
    const install = fs.readFileSync(path.join(INFRA, 'host', 'install.sh'), 'utf8');
    for (const f of HOST_FILES) {
      expect(fs.existsSync(path.join(INFRA, 'host', f)), f).toBe(true);
      if (f !== 'install.sh') expect(install, f).toContain(f);
    }
  });

  it('pins host keys for one address and keeps the other addresses', async () => {
    const dir = tmp('known-');
    const file = path.join(dir, 'known_hosts');
    fs.writeFileSync(file, '1.2.3.4 ssh-ed25519 OLDKEY\n9.9.9.9 ssh-ed25519 OTHER\n');
    pinHostKeys('1.2.3.4', ['ssh-ed25519 NEWKEY', 'ecdsa-sha2-nistp256 NEWKEY2'], file);
    expect(fs.readFileSync(file, 'utf8')).toBe('9.9.9.9 ssh-ed25519 OTHER\n1.2.3.4 ssh-ed25519 NEWKEY\n1.2.3.4 ecdsa-sha2-nistp256 NEWKEY2\n');
    expect(() => parseHandoff(JSON.stringify({ ...base, hostKeys: ['ssh-ed25519 AAA; rm -rf /'] }))).toThrow(/hostKeys/);
    expect(() => parseHandoff(JSON.stringify({ ...base, hostKeys: ['ssh-dss AAAA'] }))).toThrow(/hostKeys/);
    expect(parseHandoff(JSON.stringify(base)).hostKeys).toEqual([]);
  });

  // ssh splits UserKnownHostsFile on whitespace and allows at most 32 files: a 40-word path
  // fails unquoted ("too many … entries") and must pass as sshArgs() writes it.
  it.skipIf(!SSH)('ssh takes the known_hosts path as ONE file, spaces and all', async () => {
    const dir = tmp('kh-');
    const spaced = path.join(dir, `${Array.from({ length: 40 }, (_, i) => `w${i}`).join(' ')}`, 'known_hosts');
    const quoted = spawnSync(SSH, ['-G', ...sshArgs(path.join(dir, 'id'), { knownHosts: spaced }), '203.0.113.10'], { encoding: 'utf8' });
    expect(quoted.status, quoted.stderr).toBe(0);
    const unquoted = spawnSync(SSH, ['-G', '-o', `UserKnownHostsFile=${spaced}`, '203.0.113.10'], { encoding: 'utf8' });
    expect(unquoted.status).not.toBe(0);
    expect(unquoted.stderr).toMatch(/too many/i);
  });

  it('shred overwrites and removes a file', async () => {
    const dir = tmp('shred-');
    const f = path.join(dir, 'secret.json');
    fs.writeFileSync(f, 'secret');
    shred(f);
    expect(fs.existsSync(f)).toBe(false);
  });
});

// ── the runner's logic, sourced in bash ───────────────────────────────────────────────────
async function runner(snippet, { config = {}, env = {} } = {}) {
  const dir = tmp('runner-');
  const state = path.join(dir, 'state');
  fs.mkdirSync(state);
  fs.writeFileSync(path.join(dir, 'recipients.txt'), 'age1x8re2608e6smzvtgsah3yqp9mw4dpp2gv2ugmd3meevlhddqw95qg6pxtt\n');
  fs.writeFileSync(path.join(dir, 'pgpass'), 'h:5432:*:u:p\n');
  const cfg = {
    PGHOST: 'db.example.test', PGUSER: 'backup_reader.x', PGPASSFILE: posix(path.join(dir, 'pgpass')),
    PGSSLMODE: 'disable', PG_BINDIR: posix(path.join(dir, 'pgbin')), AGE_RECIPIENTS_FILE: posix(path.join(dir, 'recipients.txt')),
    AWS_BIN: posix(path.join(INFRA, 'test', 'fake-aws')), S3_BUCKET: 'test-backups', S3_REGION: 'eu-west-3',
    SNS_TOPIC_ARN: 'arn:aws:sns:eu-west-3:111111111111:t', STATE_DIR: posix(state), ...config,
  };
  fs.writeFileSync(path.join(dir, 'backup.env'), Object.entries(cfg).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
  fs.mkdirSync(path.join(dir, 'fakeaws'));
  const r = await bash(`set -euo pipefail; HIMMIH_BACKUP_SOURCE_ONLY=1 source "${RUNNER}"; load_config; ${snippet}`, {
    env: { HIMMIH_BACKUP_CONFIG: posix(path.join(dir, 'backup.env')), HIMMIH_BACKUP_ALLOW_INSECURE: '1', FAKE_AWS_DIR: posix(path.join(dir, 'fakeaws')), ...env },
  });
  return { ...r, dir };
}

describe('himmih-backup (runner) logic', () => {
  it('refuses unsafe or malformed configuration', async () => {
    expect((await runner('true', { env: { HIMMIH_BACKUP_ALLOW_INSECURE: '' } })).stderr).toMatch(/PGSSLMODE=disable is for local tests only/);
    expect((await runner('true', { config: { EXCLUDE_TABLE_DATA: 'public.x;drop' } })).status).toBe(2);
    expect((await runner('true', { config: { EXCLUDE_TABLE_DATA: 'Public.X' } })).status).toBe(2);
    expect((await runner('true', { config: { WATCH_TABLES: 'auth.*' } })).status).toBe(2);
    expect((await runner('true', { config: { S3_BUCKET: 'Bad_Bucket' } })).status).toBe(2);
    expect((await runner('true', { config: { RUN_HOURS_UTC: '3;4' } })).status).toBe(2);
    expect((await runner('true', { config: { PGSSLMODE: 'require' } })).status).toBe(2);
    const unknown = await runner('true', { config: { SURPRISE: 'x' } });
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toMatch(/unknown key SURPRISE/);
    expect((await runner('echo ok')).stdout.trim()).toBe('ok');
  });

  it('decides when a backup is due', async () => {
    // 2026-10-08 00:00:00 UTC
    const day = 1791417600;
    const at = (h) => day + h * 3600;
    const due = async (now, last) => (await runner(`${last === undefined ? '' : `write_state last_success ${last};`} if is_due; then echo "DUE $DUE_REASON"; else echo "NO $DUE_REASON"; fi`,
      { env: { HIMMIH_BACKUP_NOW: String(now) } })).stdout.trim();
    expect(await due(at(15))).toMatch(/^DUE no backup yet/);
    expect(await due(at(4.5), at(4))).toMatch(/^NO not due/);
    expect(await due(at(28), at(4))).toMatch(/^DUE due, inside the window/);   // next day 04:00
    expect(await due(at(37), at(4))).toMatch(/^DUE overdue/);                 // 33 h later, any hour
    expect(await due(at(27.9), at(4.5))).toMatch(/^NO not due/);                 // 23.4 h: not due yet
    expect(await due(at(31), at(4))).toMatch(/^NO due, waiting for the window/);   // 07:00, 27 h
  });

  it('filters the restore list by schema and extension, exactly', async () => {
    const toc = [
      ';', '; Archive created at 2026-10-08', ';',
      '13; 2615 16393 SCHEMA - cron supabase_admin',
      '14; 2615 16394 SCHEMA - cronos postgres',
      '4; 3079 16514 EXTENSION - pg_cron ',
      '5119; 0 0 COMMENT - EXTENSION pg_cron ',
      '5120; 0 0 ACL - SCHEMA cron supabase_admin',
      '5121; 0 0 ACL - SCHEMA cronos postgres',
      '245; 1259 16761 TABLE cron job supabase_admin',
      '5108; 0 16761 TABLE DATA cron job supabase_admin',
      '5200; 0 0 DEFAULT ACL cron DEFAULT PRIVILEGES FOR TABLES supabase_admin',
      '300; 1259 16800 TABLE public crony postgres',
      '301; 0 16800 TABLE DATA public crony postgres',
      '302; 1255 16900 FUNCTION public cron_like(text) postgres',
      '303; 0 16950 MATERIALIZED VIEW DATA public mv postgres',
      '6; 3079 16515 EXTENSION - pg_trgm ',
      '7; 3079 16516 EXTENSION - pg_net ',
      '310; 1259 17000 TABLE vault secrets supabase_admin',
    ].join('\n');
    const r = await runner(`filter_restore_list cron,net,vault pg_cron,pg_net <<'TOC'\n${toc}\nTOC`);
    expect(r.status, r.stderr).toBe(0);
    const kept = r.stdout.split('\n').filter((l) => /^\d/.test(l)).map((l) => l.split(';')[0]);
    expect(kept).toEqual(['14', '5121', '300', '301', '302', '303', '6']);
    expect(r.stderr.split('\n').filter((l) => l.startsWith('dropped')).length).toBe(9);
  });

  it('counts rows per table from the archive (COPY blocks), quoted names and empty tables included', async () => {
    const sql = [
      'SET statement_timeout = 0;',
      'COPY public.profiles (id, full_name) FROM stdin;', '1\tJoão\\nSilva', '2\ttab\\there', '\\.', '',
      'COPY public."Mixed Case" (id, "Note") FROM stdin;', '1\ta\\\\.b', '2\t\\\\.', '3\tx', '\\.', '',
      'COPY auth.users (id) FROM stdin;', '\\.', '',
      "SELECT pg_catalog.setval('public.seq', 3, true);",
    ].join('\n');
    const r = await runner(`mkdir -p "${'$'}{CFG[PG_BINDIR]}"; printf '#!/usr/bin/env bash\\ncat "%s"\\n' "${'$'}TMP_SQL" > "${'$'}{CFG[PG_BINDIR]}/pg_restore"; chmod +x "${'$'}{CFG[PG_BINDIR]}/pg_restore"; archive_counts dummy`,
      { env: { TMP_SQL: posix(writeTmp('copy.sql', sql)) } });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim().split('\n')).toEqual(['public.profiles\t2', 'public."Mixed Case"\t3', 'auth.users\t0']);
  });

  it('writes JSON strings that JSON.parse reads back unchanged', async () => {
    const nasty = 'quote" backslash\\ tab\t newline\n accent ç';
    const r = await runner(`json_string "${'$'}NASTY"`, { env: { NASTY: nasty } });
    expect(JSON.parse(r.stdout)).toBe(nasty);
  });

  it('rate-limits failure emails and always lets the first-copy email through', async () => {
    const r = await runner(`notify failure "s1" "b1"; notify failure "s2" "b2"; notify first "s3" "b3"; HIMMIH_BACKUP_NOW=$(( $(date -u +%s) + 7 * 3600 )) notify failure "s4" "b4"; ls "$FAKE_AWS_DIR/emails" | wc -l`);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim().split('\n').pop()).toBe('3');
  });

  it('an upload whose stored checksum differs is a failure', async () => {
    const r = await runner(`printf 'data' > "${'$'}STATE/f"; RUN_LOG=/dev/null; if upload "${'$'}STATE/f" daily/x.tar.age 0 r; then echo UPLOADED; else echo "FAILED ${'$'}FAIL_MESSAGE"; fi`,
      { env: { FAKE_AWS_CHECKSUM: 'AAAA' } });
    expect(r.stdout).toMatch(/^FAILED S3 stored SHA-256 'AAAA'/);
  });

  it('never overwrites: a second upload to the same key fails', async () => {
    const r = await runner(`printf 'data' > "${'$'}STATE/f"; RUN_LOG=/dev/null; upload "${'$'}STATE/f" daily/x.tar.age 0 r && echo FIRST; if upload "${'$'}STATE/f" daily/x.tar.age 0 r; then echo SECOND; else echo REFUSED; fi`);
    expect(r.stdout.trim().split('\n')).toEqual(['FIRST', 'REFUSED']);
  });
});

function sshCmd() {
  for (const candidate of ['ssh', 'C:\\Windows\\System32\\OpenSSH\\ssh.exe']) {
    const r = spawnSync(candidate, ['-V'], { encoding: 'utf8' });
    if (!r.error) return candidate;
  }
  return null;
}

function writeTmp(name, text) {
  const dir = tmp('fixture-');
  const f = path.join(dir, name);
  fs.writeFileSync(f, text);
  return f;
}

// ── the password generator ────────────────────────────────────────────────────────────────
function pythonCmd() {
  for (const candidate of [process.env.PYTHON, 'python3', 'python'].filter(Boolean)) {
    const r = spawnSync(candidate, ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' });
    if (!r.error && r.status === 0 && r.stdout.trim() === '3') return candidate;
  }
  return null;
}
const PYTHON = pythonCmd();

describe('scram_verifier.py', () => {
  it.skipIf(!PYTHON)('derives exactly the verifier RFC 5802/7677 defines (Node reference)', async () => {
    const salt = Buffer.from([...Array(16).keys()]);
    const password = 'pencil-Example_123';
    const salted = pbkdf2Sync(password, salt, 4096, 32, 'sha256');
    const stored = createHash('sha256').update(createHmac('sha256', salted).update('Client Key').digest()).digest();
    const server = createHmac('sha256', salted).update('Server Key').digest();
    const reference = `SCRAM-SHA-256$4096:${salt.toString('base64')}$${stored.toString('base64')}:${server.toString('base64')}`;
    const r = spawnSync(PYTHON, ['-B', '-c',
      `import sys; sys.path.insert(0, ${JSON.stringify(path.join(INFRA, 'host'))}); import scram_verifier as s; print(s.verifier(${JSON.stringify(password)}, bytes(range(16))))`],
    { encoding: 'utf8' });
    expect(r.stdout.trim()).toBe(reference);
  });

  it.skipIf(!PYTHON)('generate writes a 0600 libpq password file and refuses to replace it', async () => {
    const dir = tmp('scram-');
    const args = ['generate', '--pgpass', path.join(dir, 'pgpass'), '--host', 'aws-1-eu-west-1.pooler.supabase.com', '--port', '5432',
      '--user', 'backup_reader.aqntoiismiwfjnknjhyk', '--verifier-out', path.join(dir, 'v')];
    const script = path.join(INFRA, 'host', 'scram_verifier.py');
    const r1 = spawnSync(PYTHON, ['-B', script, ...args], { encoding: 'utf8' });
    expect(r1.status, r1.stderr).toBe(0);
    expect(r1.stdout).toMatch(/^SCRAM-SHA-256\$4096:/);
    expect(fs.readFileSync(path.join(dir, 'pgpass'), 'utf8')).toMatch(/^aws-1-eu-west-1\.pooler\.supabase\.com:5432:\*:backup_reader\.aqntoiismiwfjnknjhyk:[A-Za-z0-9_-]{43}\n$/);
    expect(r1.stdout).not.toContain(fs.readFileSync(path.join(dir, 'pgpass'), 'utf8').trim().split(':').pop());
    const r2 = spawnSync(PYTHON, ['-B', script, ...args], { encoding: 'utf8' });
    expect(r2.status).toBe(2);
    const check = spawnSync(PYTHON, ['-B', script, 'check', '--pgpass', path.join(dir, 'pgpass'), '--verifier-file', path.join(dir, 'v')], { encoding: 'utf8' });
    expect(check.status).toBe(0);
  });
});

// ── the role migration, as text ───────────────────────────────────────────────────────────
describe('migration 20261008183000_offsite_backup_reader', () => {
  const sql = fs.readFileSync(path.join(INFRA, '..', '..', 'supabase', 'migrations', '20261008183000_offsite_backup_reader.sql'), 'utf8');
  const code = sql.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n');

  it('carries no password and grants nothing but pg_read_all_data and CONNECT', async () => {
    expect(code).not.toMatch(/password\s+'/i);
    expect(code).not.toMatch(/SCRAM-SHA-256\$/);
    const grants = [...code.matchAll(/^\s*grant\s+(.+?)\s+to\s+backup_reader/gim)].map((m) => m[1].toLowerCase());
    expect(grants).toEqual(['pg_read_all_data']);
    expect(code).toMatch(/grant connect on database %I to backup_reader/);
    expect(code).not.toMatch(/grant\s+(insert|update|delete|truncate|all)\b[^;]*backup_reader/i);
  });

  it('creates the role fail-closed and audits it', async () => {
    expect(code).toMatch(/create role backup_reader with login nosuperuser nocreatedb nocreaterole inherit\s+bypassrls noreplication connection limit 3/);
    expect(code).toMatch(/alter role backup_reader set default_transaction_read_only = on/);
    for (const check of ['memberships must be exactly pg_read_all_data', 'holds write privileges on', 'can CREATE in schema', 'can CREATE in the database']) {
      expect(code).toContain(check);
    }
    // PG16+: a CREATEROLE non-superuser may not mention SUPERUSER in ALTER ROLE at all.
    expect(code).not.toMatch(/alter role backup_reader with[^;]*superuser/i);
  });
});
