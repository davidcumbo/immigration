#!/usr/bin/env node
/**
 * The staff console's Cloudflare side, as code (docs/runbooks/staff-console.md).
 *
 *   node scripts/console-setup.mjs init              a new secret hostname and link secret → the secrets file (never overwrites)
 *   node scripts/console-setup.mjs staff             who the Access allowlist holds (read-only, from the database)
 *   node scripts/console-setup.mjs plan              what apply would change (read-only; the default)
 *   node scripts/console-setup.mjs apply [--edge-mfa]
 *                                                    Access policy + application, then the link secret on the main
 *                                                    Worker, then — only once the console Worker owns its route —
 *                                                    the DNS record, so the name never resolves to anything unguarded
 *   node scripts/console-setup.mjs deploy            the console Worker (dist-console) with its route and secrets
 *   node scripts/console-setup.mjs verify            probes from outside: DNS, certificate, Access in front of every path
 *   node scripts/console-setup.mjs copy-url          puts the console's address on the clipboard (it is never printed)
 *   node scripts/console-setup.mjs rollback [--yes]  DNS first, then the Worker, then Access (dry run without --yes)
 *
 * THE HOSTNAME IS NEVER PRINTED. Every line this script writes — its own, Cloudflare's errors and
 * wrangler's output — passes through mask(), which replaces the name with ‹console host›. It lives
 * in the secrets file (gitignored by ".env*"), in Cloudflare, and nowhere else: not in git, not in a
 * terminal transcript, not in a build.
 *
 * Why these choices (see the runbook for the full threat model):
 *   - one random 20-character label under the zone, so the zone's *.immitrip.com certificate covers
 *     it. A Pages or Workers CUSTOM DOMAIN would get a certificate of its own, and every certificate
 *     is published in Certificate Transparency logs, which scanners watch for new names. A Worker
 *     ROUTE on a proxied, originless record creates no certificate at all;
 *   - Cloudflare Access in front of every path: a staff allowlist built from the database (admins,
 *     financial staff, active workers), one-time PIN by e-mail, 8-hour sessions, an HttpOnly binding
 *     cookie, not listed in the App Launcher; optionally (--edge-mfa) Access's own phishing-resistant
 *     second factor (Face ID / Touch ID / Windows Hello / security key) once the organization allows it;
 *   - order: Access exists before the Worker answers, and the Worker before the name resolves.
 *
 * Tokens: CLOUDFLARE_EDGE_SETUP_TOKEN (Access apps and policies + DNS, as for the edge database
 * path; or the gitignored cloudflare-pro-setup/.env), CLOUDFLARE_API_TOKEN for wrangler and the
 * Worker routes, and the Supabase management token from .mcp.json (or SUPABASE_ACCESS_TOKEN) for
 * the staff list.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { CONSOLE_SECRETS_FILE, builtOutputFailures } from './console-isolation.mjs';
import { ACCOUNT_ID, CloudflareApi, ZONE_ID, ZONE_NAME, readToken } from './edge-db-setup.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const WORKER_NAME = 'himmih-console';
export const CONSOLE_CONFIG = 'wrangler.console.jsonc';
export const MAIN_WORKER_CONFIG = 'wrangler.worker.jsonc';
/** Shown on the Access login page: says nothing about what is behind it. */
export const APP_NAME = 'HIMMIH';
export const POLICY_NAME = 'himmih-console staff';
export const TEAM_DOMAIN = 'https://lucky-waterfall-d595.cloudflareaccess.com';
export const SESSION_DURATION = '8h';
export const EDGE_MFA_AUTHENTICATORS = ['biometrics', 'security_key'];
const SUPABASE_REF = 'aqntoiismiwfjnknjhyk';
const LABEL_LENGTH = 20;
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const A = `/accounts/${ACCOUNT_ID}`;
const Z = `/zones/${ZONE_ID}`;
const COMMANDS = ['init', 'staff', 'allow', 'plan', 'apply', 'deploy', 'verify', 'copy-url', 'rollback'];
const USAGE = `console-setup — ${COMMANDS.join(' | ')}   [--edge-mfa] [--yes]   (allow <staff e-mail>[,<staff e-mail>…])`;

// ── Pure pieces (exported for the tests) ──────────────────────────────────────────────────

/** A single random label under the zone: 20 characters, starting with a letter (≈ 2^103 names). */
export function generateConsoleHost(randomBytes = crypto.randomBytes) {
  let label = '';
  while (label.length < LABEL_LENGTH) {
    for (const byte of randomBytes(32)) {
      // 252 = 7 × 36: rejection sampling keeps every character equally likely.
      if (byte >= 252 || label.length >= LABEL_LENGTH) continue;
      const char = ALPHABET[byte % 36];
      if (label.length === 0 && !/[a-z]/.test(char)) continue;
      label += char;
    }
  }
  return `${label}.${ZONE_NAME}`;
}

const HOST_RE = new RegExp(`^[a-z][a-z0-9]{${LABEL_LENGTH - 1}}\\.${ZONE_NAME.replace('.', '\\.')}$`);
export const validConsoleHost = (host) => typeof host === 'string' && HOST_RE.test(host);

/** Replaces the console's name (and its bare label) in any text before it is shown. */
export function mask(text, host) {
  if (!host) return String(text);
  const label = host.split('.')[0];
  return String(text).split(host).join('‹console host›').split(label).join('‹console host›');
}

export function parseSecrets(text) {
  const values = {};
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && !line.trimStart().startsWith('#')) values[match[1]] = match[2].replace(/^["']|["']$/g, '');
  }
  return values;
}

export function serializeSecrets(values) {
  const keys = ['CONSOLE_HOST', 'CONSOLE_LINK_SECRET', 'ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'ACCESS_APP_ID', 'ACCESS_POLICY_ID', 'ACCESS_ALLOWLIST'];
  return [
    '# HIMMIH staff console — secret configuration (scripts/console-setup.mjs).',
    '# Gitignored (".env*"). Never paste it, commit it or copy it anywhere else.',
    ...keys.filter((key) => values[key]).map((key) => `${key}=${values[key]}`),
    '',
  ].join('\n');
}

/** Admins, financial staff and active workers with a confirmed, unbanned account — lower-case, sorted. */
export const STAFF_SQL = `
  select distinct lower(u.email) as email
  from auth.users u
  where u.email is not null
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until < now())
    and (
      exists (select 1 from public.user_roles r where r.user_id = u.id and (r.role = 'admin' or r.financial_role is not null))
      or exists (select 1 from public.workers w where w.id = u.id and w.is_active)
    )
  order by 1`;

/** ACCESS_ALLOWLIST: comma-separated e-mails, lower-case, de-duplicated. */
export function parseAllowlist(text) {
  return [...new Set(String(text ?? '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean))].sort();
}

/**
 * Who Access admits: the database's staff, narrowed to ACCESS_ALLOWLIST when the owner set one.
 * Never wider than the staff list — a listed e-mail that is no longer staff is simply left out.
 */
export function admittedStaff(staff, allowlist) {
  if (!allowlist) return staff;
  const chosen = parseAllowlist(allowlist);
  return staff.filter((email) => chosen.includes(email));
}

/**
 * The e-mails the staff policy holds after an apply. The OWNER manages this list in the Cloudflare
 * dashboard (Zero Trust → Access controls → Policies → "himmih-console staff"): apply never removes
 * an e-mail already there, it only adds the admitted staff that are missing. Removing someone is
 * done in the dashboard (and by deactivating them, which the database enforces at once).
 */
export function policyEmailsAfterApply(policy, staff) {
  return [...new Set([...policyEmails(policy), ...staff])].sort();
}

export function desiredPolicy(emails) {
  if (!emails.length) throw new Error('the staff list is empty — refusing to create an Access policy that admits nobody (or, edited later, everybody)');
  return {
    name: POLICY_NAME,
    decision: 'allow',
    include: emails.map((email) => ({ email: { email } })),
    exclude: [],
    require: [],
  };
}

/**
 * `idpId` null: the organization has no login method configured explicitly, and Access offers its
 * defaults (one-time PIN by e-mail, and the Cloudflare account login). The policy still admits only
 * the listed e-mails, whichever method proves them.
 */
export function desiredApp({ host, policyId, idpId, edgeMfa }) {
  return {
    name: APP_NAME,
    type: 'self_hosted',
    domain: host,
    session_duration: SESSION_DURATION,
    app_launcher_visible: false,
    allowed_idps: idpId ? [idpId] : [],
    auto_redirect_to_identity: Boolean(idpId),
    enable_binding_cookie: true,
    http_only_cookie_attribute: true,
    same_site_cookie_attribute: 'lax',
    skip_interstitial: true,
    options_preflight_bypass: false,
    service_auth_401_redirect: false,
    policies: [{ id: policyId, precedence: 1 }],
    ...(edgeMfa ? { mfa_config: { mfa_disabled: false, allowed_authenticators: EDGE_MFA_AUTHENTICATORS, session_duration: SESSION_DURATION } } : {}),
  };
}

const sameSet = (a, b) => a.length === b.length && a.every((value) => b.includes(value));
export const policyEmails = (policy) => (policy?.include ?? []).map((rule) => rule?.email?.email?.toLowerCase()).filter(Boolean).sort();

export function policyMatches(policy, emails) {
  return Boolean(policy) && policy.decision === 'allow' && sameSet(policyEmails(policy), emails)
    && (policy.include ?? []).length === emails.length && !(policy.require ?? []).length && !(policy.exclude ?? []).length;
}

export function appMatches(app, desired) {
  if (!app) return false;
  const policyIds = (app.policies ?? []).map((policy) => policy?.id).filter(Boolean);
  const fields = ['type', 'domain', 'session_duration', 'app_launcher_visible', 'auto_redirect_to_identity', 'enable_binding_cookie',
    'http_only_cookie_attribute', 'same_site_cookie_attribute', 'skip_interstitial', 'options_preflight_bypass'];
  return fields.every((field) => app[field] === desired[field])
    && sameSet(app.allowed_idps ?? [], desired.allowed_idps)
    && sameSet(policyIds, desired.policies.map((policy) => policy.id))
    && (!desired.mfa_config || (app.mfa_config?.mfa_disabled === false && sameSet(app.mfa_config?.allowed_authenticators ?? [], desired.mfa_config.allowed_authenticators)));
}

export const dnsMatches = (record) => Boolean(record) && record.type === 'AAAA' && record.content === '100::' && record.proxied === true;
export const routeFor = (routes, host) => (routes ?? []).find((route) => route?.pattern === `${host}/*`) ?? null;

// ── Files and processes ───────────────────────────────────────────────────────────────────

export function secretsPath(env, repoRoot) {
  return env.CONSOLE_SECRETS_FILE || path.join(repoRoot, CONSOLE_SECRETS_FILE);
}

function readSecrets(file) {
  if (!fs.existsSync(file)) throw new Error(`no secrets file at ${file} — run: node scripts/console-setup.mjs init`);
  const values = parseSecrets(fs.readFileSync(file, 'utf8'));
  if (!validConsoleHost(values.CONSOLE_HOST)) throw new Error(`${file}: CONSOLE_HOST is missing or malformed`);
  if (!values.CONSOLE_LINK_SECRET || values.CONSOLE_LINK_SECRET.length < 43) throw new Error(`${file}: CONSOLE_LINK_SECRET is missing or too short`);
  return values;
}

function writeSecrets(file, values) {
  fs.writeFileSync(file, serializeSecrets(values), { mode: 0o600 });
}

/** wrangler from this checkout's node_modules, with no shell: arguments are never re-parsed. */
function spawnWrangler(repoRoot, args, input) {
  const entry = path.join(repoRoot, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  return spawnSync(process.execPath, [entry, ...args], { cwd: repoRoot, input, encoding: 'utf8', env: { ...process.env, CI: '1' } });
}

/** The wrangler commands this script runs; `spawn` is replaceable so the tests never start one. */
export function wranglerTool(repoRoot, spawn = spawnWrangler) {
  return {
    /** Runs a command and shows its output — masked, like every line this script writes. */
    run(args, { input, host, out } = {}) {
      const result = spawn(repoRoot, args, input);
      for (const line of `${result.stdout ?? ''}${result.stderr ?? ''}`.split(/\r?\n/)) if (line.trim()) out?.(mask(line, host));
      if (result.status !== 0) throw new Error(`wrangler ${args[0]} ${args[1] ?? ''} exited with ${result.status}`);
    },
    /** The names (never values) of the main Worker's secrets. */
    mainWorkerSecretNames() {
      const result = spawn(repoRoot, ['secret', 'list', '--config', MAIN_WORKER_CONFIG, '--format', 'json']);
      if (result.status !== 0) throw new Error('could not list the main Worker\'s secrets (wrangler secret list)');
      const names = JSON.parse(result.stdout.slice(result.stdout.indexOf('['))).map((secret) => secret?.name);
      return names.filter((name) => typeof name === 'string');
    },
  };
}

async function fetchStaff(env, repoRoot, fetchImpl) {
  let token = env.SUPABASE_ACCESS_TOKEN;
  if (!token) {
    try {
      token = JSON.parse(fs.readFileSync(path.join(repoRoot, '.mcp.json'), 'utf8')).mcpServers.supabase.env.SUPABASE_ACCESS_TOKEN;
    } catch {
      throw new Error('no SUPABASE_ACCESS_TOKEN and no readable .mcp.json — the staff list comes from the database');
    }
  }
  const response = await fetchImpl(`https://api.supabase.com/v1/projects/${SUPABASE_REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `begin read only; ${STAFF_SQL};` }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`staff query answered HTTP ${response.status}`);
  const rows = await response.json();
  return [...new Set((Array.isArray(rows) ? rows : []).map((row) => String(row.email).toLowerCase()))].sort();
}

async function readState(cf, routesApi, host) {
  const idps = await cf.get(`${A}/access/identity_providers`, 'List login methods');
  const idp = (idps ?? []).find((provider) => provider?.type === 'onetimepin') ?? null;
  const policies = await cf.get(`${A}/access/policies`, 'List Access policies');
  const policy = (policies ?? []).find((candidate) => candidate?.name === POLICY_NAME) ?? null;
  const apps = await cf.get(`${A}/access/apps`, 'List Access applications');
  const app = (apps ?? []).find((candidate) => candidate?.domain === host) ?? null;
  const records = await cf.get(`${Z}/dns_records?name=${encodeURIComponent(host)}`, 'List DNS records');
  const dns = (records ?? []).find((record) => record?.name === host) ?? null;
  const routes = routesApi ? await routesApi.get(`${Z}/workers/routes`, 'List Worker routes') : null;
  return { idp, policy, app, dns, route: routes ? routeFor(routes, host) : undefined };
}

// ── Commands ──────────────────────────────────────────────────────────────────────────────

function init({ file, out }) {
  if (fs.existsSync(file)) throw new Error(`${file} already exists — init never replaces the console's name or secret`);
  const values = {
    CONSOLE_HOST: generateConsoleHost(),
    CONSOLE_LINK_SECRET: crypto.randomBytes(48).toString('base64url'),
    ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
  };
  writeSecrets(file, values);
  out(`init: wrote ${file} — a new ‹console host› (20 random characters under ${ZONE_NAME}) and a 384-bit link secret`);
  out('next: node scripts/console-setup.mjs plan');
  return 0;
}

function planRows(state, staff, desired) {
  const rows = [];
  const row = (resource, action, detail) => rows.push({ resource, action, detail });
  row('login method', 'unchanged', state.idp ? 'One-time PIN (configured)' : "Access's defaults (one-time PIN by e-mail, Cloudflare account login)");
  const emails = policyEmailsAfterApply(state.policy, staff);
  row('Access policy', state.policy ? (policyMatches(state.policy, emails) ? 'unchanged' : 'update') : 'create', `allow ${emails.length} e-mail(s); dashboard additions kept`);
  const app = desired(state.policy?.id ?? 'policy', state.idp?.id ?? null);
  row('Access application', state.app ? (appMatches(state.app, app) ? 'unchanged' : 'update') : 'create', `‹console host›, ${SESSION_DURATION} sessions, hidden from the App Launcher${app.mfa_config ? ', Access MFA: biometrics or security key' : ''}`);
  if (state.route === undefined) row('Worker route', 'unknown', 'CLOUDFLARE_API_TOKEN is needed to read Worker routes');
  else row('Worker route', state.route ? 'unchanged' : 'deploy', state.route ? `‹console host›/* → ${state.route.script}` : 'missing — npm run console:deploy');
  row('DNS record', state.dns ? (dnsMatches(state.dns) ? 'unchanged' : 'conflict') : (state.route ? 'create' : 'waits'),
    state.dns ? `${state.dns.type} ${state.dns.content} proxied=${state.dns.proxied}` : 'AAAA 100:: proxied — created last, once the Worker owns the route');
  return rows;
}

async function plan({ cf, routesApi, secrets, staff, edgeMfa, out }) {
  const host = secrets.CONSOLE_HOST;
  const state = await readState(cf, routesApi, host);
  const rows = planRows(state, staff, (policyId, idpId) => desiredApp({ host, policyId, idpId, edgeMfa }));
  out(`plan — the staff console on ‹console host› (nothing is written)`);
  for (const { resource, action, detail } of rows) out(`  ${action.padEnd(9)} ${resource.padEnd(19)} ${mask(detail, host)}`);
  return rows.some((row) => row.action === 'conflict' || row.action === 'blocked') ? 1 : 0;
}

async function apply({ cf, routesApi, secrets, staff, edgeMfa, file, wrangler, out }) {
  const host = secrets.CONSOLE_HOST;
  let state = await readState(cf, routesApi, host);
  if (state.dns && !dnsMatches(state.dns)) throw new Error('a DNS record for ‹console host› exists and is not ours (AAAA 100:: proxied) — nothing was changed');

  // 1. The policy, then the application: Access guards the name before anything answers on it.
  //    The owner manages the list in the dashboard; this only adds staff that are missing.
  const emails = policyEmailsAfterApply(state.policy, staff);
  const policyBody = desiredPolicy(emails);
  const policy = state.policy
    ? (policyMatches(state.policy, emails) ? state.policy : await cf.put(`${A}/access/policies/${state.policy.id}`, policyBody, 'Update the staff policy'))
    : await cf.post(`${A}/access/policies`, policyBody, 'Create the staff policy');
  out(`  ok  Access policy: ${emails.length} e-mail(s) (e-mails added in the dashboard are kept)`);
  const appBody = desiredApp({ host, policyId: policy.id, idpId: state.idp?.id ?? null, edgeMfa });
  const app = state.app
    ? (appMatches(state.app, appBody) ? state.app : await cf.put(`${A}/access/apps/${state.app.id}`, appBody, 'Update the Access application'))
    : await cf.post(`${A}/access/apps`, appBody, 'Create the Access application');
  if (!/^[a-f0-9]{64}$/.test(app.aud ?? '')) throw new Error('the Access application has no AUD tag');
  writeSecrets(file, { ...secrets, ACCESS_TEAM_DOMAIN: secrets.ACCESS_TEAM_DOMAIN || TEAM_DOMAIN, ACCESS_AUD: app.aud, ACCESS_APP_ID: app.id, ACCESS_POLICY_ID: policy.id });
  out('  ok  Access application in front of ‹console host› (AUD tag saved to the secrets file)');

  // 2. The main Worker's half of the console link (stdin, byte-exact: no trailing newline). Only
  //    when it is missing: every `secret put` is a new production version of the main Worker.
  if (wrangler.mainWorkerSecretNames().includes('CONSOLE_LINK_SECRET')) {
    out('  ok  CONSOLE_LINK_SECRET already set on the main Worker (rotation: runbook § Rotating the link secret)');
  } else {
    wrangler.run(['secret', 'put', 'CONSOLE_LINK_SECRET', '--config', MAIN_WORKER_CONFIG], { input: secrets.CONSOLE_LINK_SECRET, host, out });
    out('  ok  CONSOLE_LINK_SECRET set on the main Worker');
  }

  // 3. The name resolves only once the console Worker owns its route.
  state = await readState(cf, routesApi, host);
  if (state.dns) {
    out('  ok  DNS record already in place');
  } else if (!state.route) {
    out('  ..  DNS record not created yet: the console Worker has no route — run npm run console:deploy, then apply again');
  } else {
    await cf.post(`${Z}/dns_records`, { type: 'AAAA', name: host, content: '100::', proxied: true, ttl: 1 }, 'Create the DNS record');
    out('  ok  DNS record AAAA 100:: proxied — ‹console host› now resolves, behind Access');
  }
  return 0;
}

function deploy({ secrets, repoRoot, wrangler, out }) {
  const host = secrets.CONSOLE_HOST;
  if (!/^[a-f0-9]{64}$/.test(secrets.ACCESS_AUD ?? '')) throw new Error('no ACCESS_AUD in the secrets file — run apply first, so Access exists before the Worker answers');
  const failures = builtOutputFailures(path.join(repoRoot, 'dist-console'), 'console', host);
  if (failures.length) throw new Error(`dist-console failed its isolation check:\n${failures.map((line) => `  - ${mask(line, host)}`).join('\n')}`);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'himmih-console-'));
  const secretsFile = path.join(temp, 'secrets.json');
  try {
    fs.writeFileSync(secretsFile, JSON.stringify({
      CONSOLE_HOST: host,
      ACCESS_TEAM_DOMAIN: secrets.ACCESS_TEAM_DOMAIN || TEAM_DOMAIN,
      ACCESS_AUD: secrets.ACCESS_AUD,
      CONSOLE_LINK_SECRET: secrets.CONSOLE_LINK_SECRET,
    }), { mode: 0o600 });
    wrangler.run(['deploy', '--config', CONSOLE_CONFIG, '--routes', `${host}/*`, '--secrets-file', secretsFile], { host, out });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  out('deploy: himmih-console is live on its route; next: node scripts/console-setup.mjs apply (creates the DNS record if it is missing)');
  return 0;
}

async function resolveHost(host) {
  const response = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(10_000) });
  const body = await response.json();
  return (body.Answer ?? []).filter((answer) => answer.type === 1).map((answer) => answer.data);
}

function peerCertificate(ip, host) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: ip, port: 443, servername: host, rejectUnauthorized: true }, () => {
      resolve(socket.getPeerCertificate());
      socket.end();
    });
    socket.setTimeout(10_000, () => socket.destroy(new Error('TLS timeout')));
    socket.on('error', reject);
  });
}

function probe(ip, host, pathname, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request({ host: ip, port: 443, servername: host, method, path: pathname, headers: { Host: host, 'User-Agent': 'himmih-console-verify', ...headers }, timeout: 10_000 }, (response) => {
      response.resume();
      resolve({ status: response.statusCode, location: response.headers.location ?? '' });
    });
    request.on('timeout', () => request.destroy(new Error('HTTP timeout')));
    request.on('error', reject);
    request.end();
  });
}

async function verify({ secrets, out }) {
  const host = secrets.CONSOLE_HOST;
  const team = new URL(secrets.ACCESS_TEAM_DOMAIN || TEAM_DOMAIN).hostname;
  const checks = [];
  const check = (ok, text) => checks.push({ ok, text });
  const addresses = await resolveHost(host);
  check(addresses.length > 0, addresses.length ? `DNS (1.1.1.1): ‹console host› resolves to ${addresses.length} Cloudflare address(es)` : 'DNS: ‹console host› does not resolve');
  if (addresses.length) {
    const ip = addresses[0];
    const certificate = await peerCertificate(ip, host);
    const names = String(certificate.subjectaltname ?? '').split(',').map((name) => name.trim().replace(/^DNS:/, ''));
    check(names.includes(`*.${ZONE_NAME}`) && !names.includes(host), names.includes(host)
      ? 'certificate: names ‹console host› itself — it is in Certificate Transparency logs'
      : `certificate: the zone's *.${ZONE_NAME} wildcard; no certificate names ‹console host›`);
    // A forged token in Access's own header changes nothing: Access answers before the Worker.
    const forged = { 'Cf-Access-Jwt-Assertion': 'eyJhbGciOiJub25lIn0.eyJlbWFpbCI6ImFAYi5jbyJ9.' };
    for (const [pathname, headers] of [['/', {}], ['/employee', {}], ['/assets/x.js', {}], ['/api/console/identity', {}], ['/robots.txt', {}], ['/', forged]]) {
      const result = await probe(ip, host, pathname, { headers });
      const toAccess = result.status === 302 && new URL(result.location, `https://${host}`).hostname === team;
      check(toAccess, `GET ${pathname}${headers === forged ? ' (forged Access header)' : ''}: ${result.status}${toAccess ? ' → Cloudflare Access login' : ` ${mask(result.location, host)}`}`);
    }
  }
  for (const item of checks) out(`  ${item.ok ? 'ok  ' : 'FAIL'}  ${item.text}`);
  const failures = checks.filter((item) => !item.ok).length;
  out(failures ? `verify: ${failures} check(s) failed` : 'verify: every path answers only with the Access login; the name has no certificate of its own');
  out('signed-in checks are by hand (they need a staff inbox): runbook § First sign-in');
  return failures ? 1 : 0;
}

function copyUrl({ secrets, out }) {
  const url = `https://${secrets.CONSOLE_HOST}/`;
  const [command, args] = process.platform === 'win32' ? ['clip', []] : process.platform === 'darwin' ? ['pbcopy', []] : ['xclip', ['-selection', 'clipboard']];
  const result = spawnSync(command, args, { input: url });
  if (result.status !== 0) throw new Error('no clipboard tool — open the secrets file and read CONSOLE_HOST there');
  out('copy-url: the console address is on the clipboard. Paste it into the browser and bookmark it; do not send it by e-mail or chat.');
  return 0;
}

async function rollback({ cf, routesApi, secrets, yes, wrangler, out }) {
  const host = secrets.CONSOLE_HOST;
  const state = await readState(cf, routesApi, host);
  const steps = [
    state.dns && ['DNS record', () => cf.delete(`${Z}/dns_records/${state.dns.id}`, 'Delete the DNS record')],
    ['console Worker', () => wrangler.run(['delete', '--config', CONSOLE_CONFIG, '--force'], { host, out })],
    state.app && ['Access application', () => cf.delete(`${A}/access/apps/${state.app.id}`, 'Delete the Access application')],
    state.policy && ['Access policy', () => cf.delete(`${A}/access/policies/${state.policy.id}`, 'Delete the staff policy')],
  ].filter(Boolean);
  out(`rollback — ${yes ? 'deleting' : 'would delete (dry run; add --yes)'}, in this order: ${steps.map(([name]) => name).join(', ')}`);
  if (!yes) return 0;
  let failed = 0;
  // Every step is tried even when one fails: the DNS record going first already made the name
  // unreachable, and a half-done rollback must still remove what it can.
  for (const [name, action] of steps) {
    try {
      await action();
      out(`  ok  ${name} removed`);
    } catch (error) {
      failed += 1;
      out(`  FAIL ${name}: ${error.message}`);
    }
  }
  out(failed
    ? `rollback: ${failed} step(s) failed — run it again, or remove them in the dashboard`
    : 'rollback: done. The secrets file is kept; the main Worker keeps CONSOLE_LINK_SECRET (harmless without the console).');
  return failed ? 1 : 0;
}

// ── Entry ─────────────────────────────────────────────────────────────────────────────────

export async function run(argv, io = {}) {
  const env = io.env ?? process.env;
  const repoRoot = io.repoRoot ?? REPO_ROOT;
  const file = secretsPath(env, repoRoot);
  let host = null;
  const out = (line) => (io.stdout ?? ((text) => process.stdout.write(`${text}\n`)))(mask(line, host));
  const err = (line) => (io.stderr ?? ((text) => process.stderr.write(`${text}\n`)))(mask(line, host));
  const positional = argv.filter((arg) => !arg.startsWith('--'));
  const command = positional[0] ?? 'plan';
  const flags = new Set(argv.filter((arg) => arg.startsWith('--')));
  const unknown = [...flags].filter((flag) => !['--edge-mfa', '--yes'].includes(flag));
  if (!COMMANDS.includes(command) || unknown.length) {
    err(USAGE);
    return 2;
  }
  const fetchImpl = io.fetch ?? globalThis.fetch;
  const wrangler = wranglerTool(repoRoot, io.spawnWrangler);
  try {
    if (command === 'init') return init({ file, out });
    const secrets = readSecrets(file);
    host = secrets.CONSOLE_HOST;
    if (command === 'copy-url') return copyUrl({ secrets, out });
    if (command === 'deploy') return deploy({ secrets, repoRoot, wrangler, out });
    if (command === 'verify') return await verify({ secrets, out });
    const everyone = command === 'rollback' ? [] : await fetchStaff(env, repoRoot, fetchImpl);
    if (command === 'allow') {
      const chosen = parseAllowlist(positional.slice(1).join(','));
      const notStaff = chosen.filter((email) => !everyone.includes(email));
      if (!chosen.length || notStaff.length) throw new Error(`allow takes staff e-mails only (admins, financial staff, active workers)${notStaff.length ? ` — not staff: ${notStaff.join(', ')}` : ''}`);
      writeSecrets(file, { ...secrets, ACCESS_ALLOWLIST: chosen.join(',') });
      out(`allow: the Access allowlist is now ${chosen.length} staff e-mail(s); run apply to send it to Cloudflare`);
      return 0;
    }
    const staff = admittedStaff(everyone, secrets.ACCESS_ALLOWLIST);
    if (command === 'staff') {
      out(`staff — ${everyone.length} staff account(s) in the database; the Access allowlist admits ${staff.length}${secrets.ACCESS_ALLOWLIST ? ' (ACCESS_ALLOWLIST)' : ''}:`);
      for (const email of everyone) out(`  ${staff.includes(email) ? 'admitted' : 'left out'}  ${email}`);
      return 0;
    }
    const readOnly = command === 'plan' || (command === 'rollback' && !flags.has('--yes'));
    const cf = new CloudflareApi({ token: readToken(env, repoRoot), readOnly, fetchImpl, sleep: io.sleep });
    const routesApi = env.CLOUDFLARE_API_TOKEN ? new CloudflareApi({ token: env.CLOUDFLARE_API_TOKEN, readOnly: true, fetchImpl, sleep: io.sleep }) : null;
    const context = { cf, routesApi, secrets, staff, edgeMfa: flags.has('--edge-mfa'), file, repoRoot, wrangler, out, yes: flags.has('--yes') };
    if (command === 'plan') return await plan(context);
    if (command === 'apply') return await apply(context);
    return await rollback(context);
  } catch (error) {
    err(`failed: ${error.message}`);
    return 1;
  }
}

const IS_ENTRY_POINT = Boolean(process.argv[1]) && (() => {
  const script = path.resolve(process.argv[1]);
  const self = fileURLToPath(import.meta.url);
  return process.platform === 'win32' ? script.toLowerCase() === self.toLowerCase() : script === self;
})();

if (IS_ENTRY_POINT) run(process.argv.slice(2)).then((code) => process.exit(code));
