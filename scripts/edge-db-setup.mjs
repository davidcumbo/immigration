#!/usr/bin/env node
// The Cloudflare side of the edge database path (docs/runbooks/edge-db.md), as code. Five resources,
// each idempotent by name, in the order they depend on each other:
//
//   1. a Cloudflare Tunnel `himmih-edge-db` (remotely managed: config_src cloudflare);
//   2. its configuration — ONE tcp ingress: db-edge.immitrip.com → tcp://<Supabase host>:5432, then
//      the http_status:404 catch-all;
//   3. the proxied CNAME db-edge → <tunnel id>.cfargotunnel.com (orange cloud: Access sits in front);
//   4. an Access service token `himmih-edge-db-hyperdrive` — the credential Hyperdrive presents as
//      CF-Access-Client-Id / CF-Access-Client-Secret (`wrangler hyperdrive create --access-client-id …`);
//   5. an Access self-hosted application on db-edge.immitrip.com with ONE policy: decision
//      non_identity ("Service Auth") including ONLY that token. No identity provider, no human login.
//
//   node scripts/edge-db-setup.mjs plan [--origin direct|pooler]           diff only (default; writes nothing)
//   node scripts/edge-db-setup.mjs apply --secrets-out <file> [--origin …]  create what is missing, read back, summarise
//   node scripts/edge-db-setup.mjs render-cloud-init --out <file> [--ssh-from <ip>] [--template infra/edge-db/lightsail-launch.sh]
//   node scripts/edge-db-setup.mjs hyperdrive-command [--origin …]         the wrangler commands to run next (placeholders, never values)
//   node scripts/edge-db-setup.mjs verify [--origin …]                      the live checklist
//   node scripts/edge-db-setup.mjs rotate-token --secrets-out <file>        a new client secret (the old one lives one more hour)
//   node scripts/edge-db-setup.mjs rollback [--yes]                         delete policy, application, token, DNS, configuration, tunnel
//
// Discipline, mirrored from cloudflare-pro-setup/: plan by default and a plan client that refuses any
// non-GET; every write is read back and compared; the API token is only ever an Authorization header
// and comes from CLOUDFLARE_EDGE_SETUP_TOKEN or the gitignored cloudflare-pro-setup/.env; secrets
// (the client secret, the tunnel token) go to the file the operator names, outside the repository,
// and nowhere else — never stdout, never git. Dependency-free. Every request has a 30 s timeout and at
// most 3 attempts (429 / 5xx / network) with backoff; exit 1 on any API error, 2 on a refusal.
//
// Request shapes (Cloudflare API docs read 2026-10-08; the fields relied on are quoted at each call):
//   POST   /accounts/{a}/cfd_tunnel                         { name, config_src: "cloudflare" }  → { id, name, status }
//   GET    /accounts/{a}/cfd_tunnel?name=…&is_deleted=false  → [{ id, name, status, deleted_at }]
//   GET    /accounts/{a}/cfd_tunnel/{id}/token                → result: the token, a plain string
//   PUT    /accounts/{a}/cfd_tunnel/{id}/configurations       { config: { ingress: [{ hostname, service }, { service }] } }
//   GET    /accounts/{a}/cfd_tunnel/{id}/configurations       → { config, source, version }
//   DELETE /accounts/{a}/cfd_tunnel/{id}/connections ; DELETE /accounts/{a}/cfd_tunnel/{id}   ("must have no active connections")
//   POST   /zones/{z}/dns_records                             { type: "CNAME", name, content, proxied, ttl, comment }
//   GET    /zones/{z}/dns_records?type=CNAME&name=…           ; PATCH/DELETE /zones/{z}/dns_records/{id}
//   POST   /accounts/{a}/access/service_tokens                { name, duration: "forever" } → { id, client_id, client_secret }  (secret shown ONCE)
//   POST   /accounts/{a}/access/service_tokens/{id}/rotate    { previous_client_secret_expires_at } → { client_id, client_secret }
//   POST   /accounts/{a}/access/apps                          { name, type: "self_hosted", domain, session_duration, app_launcher_visible, allowed_idps, auto_redirect_to_identity }
//   POST   /accounts/{a}/access/apps/{app}/policies           { name, decision: "non_identity", include: [{ service_token: { token_id } }], precedence }
import fs from 'node:fs';
import { isIPv4, isIPv6 } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const API_BASE = 'https://api.cloudflare.com/client/v4';
export const ACCOUNT_ID = '17c5b1e08e1e88ce1d6490ab28ddc4a3';
export const ZONE_ID = '6fd0ca01f3a79bbc3f4331576fbdfaae';
export const ZONE_NAME = 'immitrip.com';
export const HOSTNAME = 'db-edge.immitrip.com';
export const TUNNEL_NAME = 'himmih-edge-db';
export const APP_NAME = 'himmih-edge-db';
export const SERVICE_TOKEN_NAME = 'himmih-edge-db-hyperdrive';
export const POLICY_NAME = 'hyperdrive service token only';
export const SUPABASE_REF = 'aqntoiismiwfjnknjhyk';
export const EDGE_ROLE = 'himmih_edge';
export const ORIGIN_PORT = 5432;
/** The two hosts the tunnel may forward to: Supabase's direct endpoint (IPv6-only) or Supavisor in SESSION mode (IPv4). */
export const ORIGINS = Object.freeze({
  direct: `db.${SUPABASE_REF}.supabase.co`,
  pooler: 'aws-1-eu-west-1.pooler.supabase.com',
});
export const TOKEN_PLACEHOLDER = '__TUNNEL_TOKEN__';
export const SSH_MARKER = '__SSH_FROM__';
export const CLOUD_INIT_TEMPLATE = 'infra/edge-db/cloud-init.yaml';
/** The templates `render-cloud-init --template` accepts: `#cloud-config` user-data, or the POSIX sh
 *  launch script for AWS Lightsail (which prepends its own init and runs the file with dash). */
export const RENDER_TEMPLATES = Object.freeze([CLOUD_INIT_TEMPLATE, 'infra/edge-db/lightsail-launch.sh']);
/**
 * The ONLY wrangler config the Hyperdrive binding may live in. Every wrangler command below names
 * it: run from the repository root without `--config`, wrangler resolves wrangler.jsonc — the Pages
 * project — and `hyperdrive create` then offers (default Yes) to write the binding into it, which
 * would hand the database credential to the Pages Functions.
 */
export const WORKER_CONFIG = 'wrangler.worker.jsonc';
export const RESOURCES = Object.freeze(['tunnel', 'tunnel configuration', 'DNS record', 'service token', 'Access application']);

const TOKEN_ENV = 'CLOUDFLARE_EDGE_SETUP_TOKEN';
const ENV_FILE = 'cloudflare-pro-setup/.env';
const TIMEOUT_MS = 30_000;
const MAX_ATTEMPTS = 3;
/** The token keeps working for an hour after a rotation, so Hyperdrive is updated without a failed minute. */
const ROTATION_GRACE_MS = 60 * 60 * 1000;
const COMMANDS = ['plan', 'apply', 'render-cloud-init', 'hyperdrive-command', 'verify', 'rotate-token', 'rollback'];
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const USAGE = `edge-db-setup — plan | apply --secrets-out <file> | render-cloud-init --out <file> [--ssh-from <ip>] [--template <infra/edge-db/...>] | hyperdrive-command | verify | rotate-token --secrets-out <file> | rollback --yes   [--origin direct|pooler]`;

// ---------------------------------------------------------------------------------------------
// Pure pieces (exported for the tests)
// ---------------------------------------------------------------------------------------------

export function parseOrigin(value) {
  if (value === undefined) return ORIGINS.direct;
  if (value === 'direct' || value === ORIGINS.direct) return ORIGINS.direct;
  if (value === 'pooler' || value === ORIGINS.pooler) return ORIGINS.pooler;
  throw new Error(`--origin must be "direct" (${ORIGINS.direct}) or "pooler" (${ORIGINS.pooler}); nothing else is a database of ours`);
}

/** Supavisor identifies the tenant in the user name; the direct endpoint takes the role as is. */
export function hyperdriveUser(origin) {
  return origin === ORIGINS.pooler ? `${EDGE_ROLE}.${SUPABASE_REF}` : EDGE_ROLE;
}

/** Tunnel configuration docs: ingress `service` is "Protocol and address of destination server … tcp://" or "a HTTP status code". */
export function desiredIngress(origin) {
  return [{ hostname: HOSTNAME, service: `tcp://${origin}:${ORIGIN_PORT}` }, { service: 'http_status:404' }];
}

export function ingressMatches(config, origin) {
  const live = Array.isArray(config?.ingress) ? config.ingress : [];
  const want = desiredIngress(origin);
  if (live.length !== want.length) return false;
  return want.every((rule, index) => (live[index]?.hostname ?? undefined) === rule.hostname && live[index]?.service === rule.service);
}

export function dnsTarget(tunnelId) {
  return `${tunnelId}.cfargotunnel.com`;
}

export function dnsMatches(record, tunnelId) {
  return Boolean(record) && record.type === 'CNAME' && record.content === dnsTarget(tunnelId) && record.proxied === true;
}

/** Exactly our token, Service Auth, and nothing that could widen it (no exclude/require either). */
export function policyMatches(policy, tokenId) {
  if (!policy || !tokenId || policy.decision !== 'non_identity') return false;
  const include = Array.isArray(policy.include) ? policy.include : [];
  if (include.length !== 1 || include[0]?.service_token?.token_id !== tokenId) return false;
  const empty = (rules) => !Array.isArray(rules) || rules.length === 0;
  return empty(policy.exclude) && empty(policy.require);
}

export function sshCidr(value) {
  const address = String(value ?? '').trim();
  if (isIPv4(address)) return `${address}/32`;
  if (isIPv6(address)) return `${address}/128`;
  throw new Error(`--ssh-from needs one IP address (got "${address}")`);
}

/**
 * The template with the tunnel token in place of its single placeholder, and — only when asked —
 * the SSH marker line turned into a ufw allow rule for one address. Pure: the caller decides where
 * the result goes.
 */
export function renderCloudInit(template, tunnelToken, sshFrom) {
  const occurrences = template.split(TOKEN_PLACEHOLDER).length - 1;
  if (occurrences !== 1) throw new Error(`the template must contain ${TOKEN_PLACEHOLDER} exactly once (found ${occurrences})`);
  if (typeof tunnelToken !== 'string' || !/^[A-Za-z0-9+/=_-]{20,}$/.test(tunnelToken)) throw new Error('the tunnel token does not look like a tunnel token');
  const markers = template.split('\n').filter((line) => line.includes(SSH_MARKER));
  if (markers.length !== 1) throw new Error(`the template must contain the ${SSH_MARKER} marker line exactly once (found ${markers.length})`);
  let text = template.replace(TOKEN_PLACEHOLDER, tunnelToken);
  if (sshFrom !== undefined) {
    // The same ufw rule in the template's own syntax: a runcmd list item in #cloud-config
    // user-data, a plain command line in the POSIX launch script.
    const rule = `ufw allow proto tcp from ${sshCidr(sshFrom)} to any port 22 comment operator-temporary`;
    text = text.replace(markers[0], template.startsWith('#cloud-config') ? `  - ${rule}` : rule);
  }
  return text;
}

/** What plan prints: one row per resource, from the live state. */
export function planRows(state, origin) {
  const rows = [];
  const { tunnel, configuration, dns, token, app, policies, policy } = state;
  rows.push(tunnel
    ? { resource: 'tunnel', action: 'unchanged', detail: `${TUNNEL_NAME} ${tunnel.id} (status ${tunnel.status ?? 'unknown'})` }
    : { resource: 'tunnel', action: 'create', detail: `${TUNNEL_NAME}, remotely managed (config_src cloudflare)` });
  const want = `tcp://${origin}:${ORIGIN_PORT} behind ${HOSTNAME}`;
  if (!tunnel) rows.push({ resource: 'tunnel configuration', action: 'create', detail: want });
  else if (ingressMatches(configuration, origin)) rows.push({ resource: 'tunnel configuration', action: 'unchanged', detail: want });
  else rows.push({ resource: 'tunnel configuration', action: 'update', detail: `${describeIngress(configuration)} → ${want}` });
  if (!tunnel || !dns) rows.push({ resource: 'DNS record', action: 'create', detail: `${HOSTNAME} CNAME <tunnel id>.cfargotunnel.com, proxied` });
  else if (dnsMatches(dns, tunnel.id)) rows.push({ resource: 'DNS record', action: 'unchanged', detail: `${HOSTNAME} CNAME ${dns.content}, proxied` });
  else rows.push({ resource: 'DNS record', action: 'update', detail: `${dns.content} proxied ${dns.proxied} → ${dnsTarget(tunnel.id)} proxied true` });
  rows.push(token
    ? { resource: 'service token', action: 'unchanged', detail: `${SERVICE_TOKEN_NAME} ${token.id}${token.enabled === false ? ' (DISABLED)' : ''}` }
    : { resource: 'service token', action: 'create', detail: `${SERVICE_TOKEN_NAME}, non-expiring; the secret goes to --secrets-out` });
  if (!app) rows.push({ resource: 'Access application', action: 'create', detail: `${APP_NAME} on ${HOSTNAME} + policy "${POLICY_NAME}" (Service Auth, this token only)` });
  else if (app.domain !== HOSTNAME) rows.push({ resource: 'Access application', action: 'conflict', detail: `${APP_NAME} secures "${app.domain}", not ${HOSTNAME} — fix by hand` });
  else if (!policy) rows.push({ resource: 'Access application', action: 'update', detail: `add policy "${POLICY_NAME}" (Service Auth, this token only)` });
  else if (!policyMatches(policy, token?.id)) rows.push({ resource: 'Access application', action: 'conflict', detail: `policy "${POLICY_NAME}" is not Service Auth with exactly our token — rollback and apply again` });
  else if ((policies ?? []).length !== 1) rows.push({ resource: 'Access application', action: 'conflict', detail: `${policies.length} policies on the application; only ours may exist` });
  else rows.push({ resource: 'Access application', action: 'unchanged', detail: `${APP_NAME} ${app.id}, policy ${policy.id}` });
  return rows;
}

function describeIngress(config) {
  const live = Array.isArray(config?.ingress) ? config.ingress : [];
  return live.length ? live.map((rule) => (rule.hostname ? `${rule.hostname} → ${rule.service}` : rule.service)).join(', ') : '(no ingress)';
}

/**
 * The wrangler steps after apply — placeholders and environment variables only, never a value.
 * Every wrangler command carries `--config wrangler.worker.jsonc` (WORKER_CONFIG), and the TLS mode
 * is verify-ca for BOTH origins: `require` encrypts but authenticates nobody, and on the tunnel host
 * → database leg an on-path party could then terminate TLS and relay the SCRAM exchange, reading
 * every batch (viewer ids, follower ids). verify-full stays impossible either way, because the
 * certificate names the database host while the connection names the tunnel.
 */
export function hyperdriveCommands(origin) {
  const user = hyperdriveUser(origin);
  const pooler = origin === ORIGINS.pooler;
  const caId = pooler ? '<POOLER_CA_CERT_ID>' : '<CA_CERT_ID>';
  const lines = [
    '# 1. Supabase\'s root CA, once: Dashboard → Project Settings → Database → SSL configuration → download',
    '#    certificate (prod-ca-2021.crt: ONE root certificate, which is what Hyperdrive requires).',
    `npx wrangler cert upload certificate-authority --ca-cert prod-ca-2021.crt --name supabase-prod-ca-2021 --config ${WORKER_CONFIG}`,
    '#    → prints "ID: <CA_CERT_ID>"',
    '',
    '# 2. The Hyperdrive config. In THIS shell only, never on the command line itself:',
    '#    HIMMIH_EDGE_PASSWORD   the plaintext `node scripts/scram-verifier.mjs` printed (after its ALTER ROLE ran)',
    '#    CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET   from the --secrets-out file written by `apply`',
    `#    No port flag: Hyperdrive over Access takes the Access-protected hostname and nothing else (the`,
    `#    tunnel's own configuration says where port ${ORIGIN_PORT} is; wrangler declares the port option as`,
    '#    conflicting with the Access flags). --caching-disabled is mandatory: every call is',
    '#    `select public.fn(…)` on a volatile function the cache cannot see as a write.',
    `#    --config ${WORKER_CONFIG} on EVERY wrangler command here: without it wrangler resolves wrangler.jsonc —`,
    '#    the Pages project — and offers to write the binding there. When it asks "Would you like Wrangler to add',
    '#    it on your behalf?" answer n (or run with CI=1, whose default is no) and paste the printed id into the',
    `#    commented "hyperdrive" block of ${WORKER_CONFIG} by hand; the security gate fails if any other wrangler`,
    '#    file gains a hyperdrive key.',
    `npx wrangler hyperdrive create ${TUNNEL_NAME} --config ${WORKER_CONFIG} \\`,
    `  --host ${HOSTNAME} --database postgres --user ${user} --password "$HIMMIH_EDGE_PASSWORD" \\`,
    '  --access-client-id "$CF_ACCESS_CLIENT_ID" --access-client-secret "$CF_ACCESS_CLIENT_SECRET" \\',
    '  --caching-disabled --origin-connection-limit 8 \\',
    `  --sslmode verify-ca --ca-certificate-id ${caId}`,
  ];
  if (pooler) {
    lines.push(
      '#    Supavisor fallback: verify-ca all the same — never `require`, which encrypts but authenticates nobody.',
      '#    Read which root signs the pooler\'s chain first:',
      `#      openssl s_client -starttls postgres -connect ${ORIGINS.pooler}:${ORIGIN_PORT} -showcerts </dev/null`,
      '#    If it is Supabase\'s prod-ca-2021, <POOLER_CA_CERT_ID> is the <CA_CERT_ID> from step 1. If it is a public',
      '#    root, upload THAT one certificate (`wrangler cert upload certificate-authority --ca-cert <root>.pem',
      `#    --name <name> --config ${WORKER_CONFIG}\`, a single CA per upload) and use its id.`,
      '#    verify-full stays impossible: the certificate names the pooler, the connection names the tunnel.',
    );
  } else {
    lines.push(
      '#    verify-ca, not verify-full: the certificate names Supabase\'s hostname, the connection names the tunnel\'s.',
    );
  }
  lines.push(
    `#    → prints the config id: put it in ${WORKER_CONFIG} ("hyperdrive", uncomment the block) and in`,
    '#      infra/edge-db/probe/wrangler.probe.jsonc; then run the probe (docs/runbooks/edge-db.md).',
    'unset HIMMIH_EDGE_PASSWORD CF_ACCESS_CLIENT_SECRET',
    '',
    '# Later, without touching the Worker:',
    `npx wrangler hyperdrive update <HYPERDRIVE_CONFIG_ID> --config ${WORKER_CONFIG} --origin-password "$HIMMIH_EDGE_PASSWORD"      # password rotation (after the new verifier)`,
    `npx wrangler hyperdrive update <HYPERDRIVE_CONFIG_ID> --config ${WORKER_CONFIG} --host ${HOSTNAME} --access-client-id "$CF_ACCESS_CLIENT_ID" --access-client-secret "$CF_ACCESS_CLIENT_SECRET"   # after rotate-token`,
    `npx wrangler hyperdrive update <HYPERDRIVE_CONFIG_ID> --config ${WORKER_CONFIG} --origin-connection-limit 6`,
    `npx wrangler hyperdrive delete <HYPERDRIVE_CONFIG_ID> --config ${WORKER_CONFIG}                                                   # decommission`,
  );
  return lines;
}

// ---------------------------------------------------------------------------------------------
// The API client
// ---------------------------------------------------------------------------------------------

/** The setup token (also used by scripts/console-setup.mjs, which needs the same Access + DNS scopes). */
export function readToken(env, repoRoot) {
  if (env[TOKEN_ENV]) return env[TOKEN_ENV];
  const file = path.join(repoRoot, ENV_FILE);
  try {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const match = /^\s*CLOUDFLARE_EDGE_SETUP_TOKEN\s*=\s*(.*?)\s*$/.exec(line);
      if (match && match[1]) return match[1].replace(/^["']|["']$/g, '');
    }
  } catch {
    // Missing file or unreadable: the single message below says where the token is expected.
  }
  throw new Error(`no ${TOKEN_ENV} in the environment and no ${TOKEN_ENV}=… line in ${ENV_FILE} (gitignored; see docs/runbooks/edge-db.md for the token's scopes)`);
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function backoff(response, attempt) {
  const retryAfter = Number(response?.headers?.get?.('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter, 30) * 1000;
  return 500 * 2 ** attempt;
}

/**
 * The token is only ever an Authorization header; errors carry Cloudflare's error list and the
 * path, never the request. A read-only client refuses every non-GET, so a plan (or a rollback
 * without --yes) cannot write by mistake.
 */
export class CloudflareApi {
  #token;
  #fetch;
  #sleep;
  readOnly;
  /** Calls actually sent, for the summary. */
  requests = 0;

  constructor({ token, readOnly, fetchImpl = globalThis.fetch, sleep = defaultSleep }) {
    if (!token) throw new Error('the Cloudflare token is missing');
    this.#token = token;
    this.#fetch = fetchImpl;
    this.#sleep = sleep;
    this.readOnly = readOnly;
  }

  async request(method, pathname, body, what) {
    if (this.readOnly && method !== 'GET') throw new Error(`refusing ${method} ${pathname}: this run is read-only (plan, verify, or rollback without --yes)`);
    for (let attempt = 1; ; attempt += 1) {
      let response;
      try {
        this.requests += 1;
        response = await this.#fetch(`${API_BASE}${pathname}`, {
          method,
          headers: { authorization: `Bearer ${this.#token}`, accept: 'application/json', 'content-type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (networkError) {
        if (attempt >= MAX_ATTEMPTS) throw new Error(`${what}: ${method} ${pathname} failed ${attempt} times (${networkError?.name ?? 'network error'})`);
        await this.#sleep(backoff(null, attempt));
        continue;
      }
      if ((response.status === 429 || response.status >= 500) && attempt < MAX_ATTEMPTS) {
        await this.#sleep(backoff(response, attempt));
        continue;
      }
      const json = await response.json().catch(() => null);
      if (!response.ok || json?.success !== true) {
        const errors = Array.isArray(json?.errors) ? json.errors : [];
        const detail = errors.map((e) => (e?.code ? `[${e.code}] ${e.message}` : String(e?.message ?? ''))).filter(Boolean).join('; ') || 'no error body';
        const permission = response.status === 403 || errors.some((e) => e?.code === 10000) ? ' (the token lacks a permission — see the runbook\'s token scopes)' : '';
        throw new Error(`${what}: ${method} ${pathname} answered HTTP ${response.status} — ${detail}${permission}`);
      }
      return json.result;
    }
  }

  get(pathname, what) { return this.request('GET', pathname, undefined, what); }
  post(pathname, body, what) { return this.request('POST', pathname, body, what); }
  put(pathname, body, what) { return this.request('PUT', pathname, body, what); }
  patch(pathname, body, what) { return this.request('PATCH', pathname, body, what); }
  delete(pathname, what) { return this.request('DELETE', pathname, undefined, what); }
}

const A = `/accounts/${ACCOUNT_ID}`;
const Z = `/zones/${ZONE_ID}`;

/** Everything of ours that exists, by name; nothing else is ever touched. */
export async function readState(cf) {
  const tunnels = await cf.get(`${A}/cfd_tunnel?name=${encodeURIComponent(TUNNEL_NAME)}&is_deleted=false`, 'List tunnels');
  const tunnel = (Array.isArray(tunnels) ? tunnels : []).find((t) => t?.name === TUNNEL_NAME && !t.deleted_at) ?? null;
  const configuration = tunnel ? (await cf.get(`${A}/cfd_tunnel/${tunnel.id}/configurations`, 'Read the tunnel configuration'))?.config ?? null : null;
  const records = await cf.get(`${Z}/dns_records?type=CNAME&name=${encodeURIComponent(HOSTNAME)}`, 'List DNS records');
  const dns = (Array.isArray(records) ? records : []).find((r) => r?.name === HOSTNAME && r.type === 'CNAME') ?? null;
  const tokens = await cf.get(`${A}/access/service_tokens`, 'List service tokens');
  const token = (Array.isArray(tokens) ? tokens : []).find((t) => t?.name === SERVICE_TOKEN_NAME) ?? null;
  const apps = await cf.get(`${A}/access/apps`, 'List Access applications');
  const app = (Array.isArray(apps) ? apps : []).find((a) => a?.name === APP_NAME) ?? null;
  const policies = app ? await cf.get(`${A}/access/apps/${app.id}/policies`, 'List the application policies') : [];
  const policy = (Array.isArray(policies) ? policies : []).find((p) => p?.name === POLICY_NAME) ?? null;
  return { tunnel, configuration, dns, token, app, policies: Array.isArray(policies) ? policies : [], policy };
}

// ---------------------------------------------------------------------------------------------
// Files that hold a secret
// ---------------------------------------------------------------------------------------------

/** A secret must never be able to reach git: the file goes outside the repository, mode 0600. */
function refuseInsideRepo(file, repoRoot, what) {
  const relative = path.relative(path.resolve(repoRoot), path.resolve(file));
  const inside = relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  if (inside) throw new Error(`${what} must be written outside the repository (${path.resolve(file)} is inside ${path.resolve(repoRoot)})`);
}

function writeSecretFile(file, data) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
}

// ---------------------------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------------------------

const MARK = { create: '+', update: '~', unchanged: '=', conflict: '!' };

async function plan(cf, origin, out) {
  const rows = planRows(await readState(cf), origin);
  out(`plan — ${HOSTNAME} → tcp://${origin}:${ORIGIN_PORT} (nothing is written)`);
  for (const row of rows) out(`  ${MARK[row.action]} ${row.resource.padEnd(22)} ${row.action}: ${row.detail}`);
  const count = (action) => rows.filter((row) => row.action === action).length;
  out(`${count('create')} to create, ${count('update')} to update, ${count('unchanged')} unchanged, ${count('conflict')} in conflict`);
  if (count('create') + count('update') > 0) out('next: node scripts/edge-db-setup.mjs apply --secrets-out <file outside the repository>');
  return count('conflict') > 0 ? 1 : 0;
}

async function apply(cf, origin, options, out, err, now) {
  const before = await readState(cf);
  const conflicts = planRows(before, origin).filter((row) => row.action === 'conflict');
  if (conflicts.length) {
    for (const row of conflicts) err(`refused: ${row.resource} — ${row.detail}`);
    return 2;
  }
  if (!before.token && !options.secretsOut) {
    err(`refused: the service token does not exist yet and its secret is shown exactly once — pass --secrets-out <file outside the repository> (nothing was written)`);
    return 2;
  }
  const report = [];
  const done = (resource, status, detail) => {
    report.push({ resource, status, detail });
    out(`  ${status.padEnd(9)} ${resource}: ${detail}`);
  };
  out(`apply — ${HOSTNAME} → tcp://${origin}:${ORIGIN_PORT}`);
  let failed = false;
  try {
    // 1. Tunnel. Docs: config_src "cloudflare" = "manage the tunnel on the Zero Trust dashboard"
    //    (remotely managed: the ingress below is the whole configuration; the host only holds the token).
    let tunnel = before.tunnel;
    if (tunnel) done('tunnel', 'unchanged', `${TUNNEL_NAME} ${tunnel.id} (status ${tunnel.status ?? 'unknown'})`);
    else {
      const created = await cf.post(`${A}/cfd_tunnel`, { name: TUNNEL_NAME, config_src: 'cloudflare' }, 'Create the tunnel');
      tunnel = await cf.get(`${A}/cfd_tunnel/${created.id}`, 'Read the tunnel back');
      if (tunnel?.name !== TUNNEL_NAME) throw new Error('read-back: the tunnel does not carry the requested name');
      done('tunnel', 'created', `${TUNNEL_NAME} ${tunnel.id}`);
    }

    // 2. Configuration — PUT replaces the whole config: ONE tcp ingress plus the 404 catch-all.
    const wanted = desiredIngress(origin);
    if (before.tunnel && ingressMatches(before.configuration, origin)) done('tunnel configuration', 'unchanged', describeIngress(before.configuration));
    else {
      await cf.put(`${A}/cfd_tunnel/${tunnel.id}/configurations`, { config: { ingress: wanted } }, 'Write the tunnel configuration');
      const back = await cf.get(`${A}/cfd_tunnel/${tunnel.id}/configurations`, 'Read the tunnel configuration back');
      if (!ingressMatches(back?.config, origin)) throw new Error('read-back: the tunnel configuration is not the one written');
      done('tunnel configuration', before.tunnel && before.configuration ? 'updated' : 'created', describeIngress(back.config));
    }

    // 3. DNS — proxied (orange cloud) is what puts Access and the WAF skip rule in front of the hostname.
    const dnsBody = { type: 'CNAME', name: HOSTNAME, content: dnsTarget(tunnel.id), proxied: true, ttl: 1, comment: 'edge-db tunnel (docs/runbooks/edge-db.md); managed by scripts/edge-db-setup.mjs' };
    if (before.dns && dnsMatches(before.dns, tunnel.id)) done('DNS record', 'unchanged', `${HOSTNAME} CNAME ${before.dns.content}, proxied`);
    else {
      const written = before.dns
        ? await cf.patch(`${Z}/dns_records/${before.dns.id}`, { content: dnsBody.content, proxied: true, ttl: 1, comment: dnsBody.comment }, 'Update the DNS record')
        : await cf.post(`${Z}/dns_records`, dnsBody, 'Create the DNS record');
      const back = await cf.get(`${Z}/dns_records/${written.id}`, 'Read the DNS record back');
      if (!dnsMatches(back, tunnel.id)) throw new Error('read-back: the DNS record is not a proxied CNAME to the tunnel');
      done('DNS record', before.dns ? 'updated' : 'created', `${HOSTNAME} CNAME ${back.content}, proxied`);
    }

    // 4. Service token — duration "forever" (docs: "The special value forever for non-expiring
    //    tokens"); client_secret: "This is the only time you can get the Client Secret" — so it goes
    //    to the secrets file, here, and nowhere else.
    let token = before.token;
    if (token) done('service token', 'unchanged', `${SERVICE_TOKEN_NAME} ${token.id} (its secret is not retrievable; rotate-token issues a new one)`);
    else {
      const created = await cf.post(`${A}/access/service_tokens`, { name: SERVICE_TOKEN_NAME, duration: 'forever' }, 'Create the service token');
      if (!created?.client_id || !created?.client_secret || !created?.id) throw new Error('the service token response is missing its client id, client secret or id');
      writeSecretFile(options.secretsOut, {
        name: SERVICE_TOKEN_NAME,
        service_token_id: created.id,
        client_id: created.client_id,
        client_secret: created.client_secret,
        created_at: now().toISOString(),
        use: `wrangler hyperdrive create … --config ${WORKER_CONFIG} --access-client-id <client_id> --access-client-secret <client_secret>; delete this file afterwards`,
      });
      const list = await cf.get(`${A}/access/service_tokens`, 'Read the service token back');
      token = (Array.isArray(list) ? list : []).find((t) => t?.id === created.id) ?? null;
      if (!token) throw new Error('read-back: the service token is not listed');
      done('service token', 'created', `${SERVICE_TOKEN_NAME} ${token.id}; client id + secret written to ${path.resolve(options.secretsOut)}`);
    }

    // 5. Application + policy. Application: type "self_hosted" (required), `domain` = "The primary
    //    hostname and path secured by Access" (required), `session_duration` "Must be in the format
    //    300ms or 2h45m"; no identity provider (allowed_idps []), hidden from the launcher. Policy:
    //    `decision` "non_identity" (the dashboard's Service Auth) with ONE include rule
    //    { service_token: { token_id } }; `precedence` = "The order of execution for this policy.
    //    Must be unique for each policy within an app." The application and its policy are ONE
    //    resource in the summary (plan counts five), because an application without the policy is
    //    not usable and an extra policy would open the hostname.
    let app = before.app;
    let appStatus = 'unchanged';
    if (!app) {
      const created = await cf.post(`${A}/access/apps`, {
        name: APP_NAME,
        type: 'self_hosted',
        domain: HOSTNAME,
        session_duration: '24h',
        app_launcher_visible: false,
        allowed_idps: [],
        auto_redirect_to_identity: false,
      }, 'Create the Access application');
      app = await cf.get(`${A}/access/apps/${created.id}`, 'Read the Access application back');
      if (app?.domain !== HOSTNAME) throw new Error('read-back: the Access application does not secure the tunnel hostname');
      appStatus = 'created';
    }
    let policy = before.app ? before.policy : null;
    let policyDetail;
    if (policy && policyMatches(policy, token.id)) policyDetail = `policy "${POLICY_NAME}" ${policy.id} unchanged (Service Auth, token ${token.id})`;
    else if (policy) throw new Error(`the policy "${POLICY_NAME}" exists but is not Service Auth with exactly our token — rollback and apply again`);
    else {
      const created = await cf.post(`${A}/access/apps/${app.id}/policies`, {
        name: POLICY_NAME,
        decision: 'non_identity',
        include: [{ service_token: { token_id: token.id } }],
        precedence: 1,
      }, 'Create the Access policy');
      const list = await cf.get(`${A}/access/apps/${app.id}/policies`, 'Read the Access policies back');
      policy = (Array.isArray(list) ? list : []).find((p) => p?.id === created.id) ?? null;
      if (!policyMatches(policy, token.id)) throw new Error('read-back: the policy is not Service Auth with exactly our token');
      policyDetail = `policy "${POLICY_NAME}" ${policy.id} created (Service Auth, token ${token.id})`;
      if (appStatus === 'unchanged') appStatus = 'updated';
    }
    done('Access application', appStatus, `${APP_NAME} ${app.id} on ${app.domain}; ${policyDetail}`);
  } catch (error) {
    failed = true;
    err(`FAILED: ${error.message}`);
  }
  const created = report.filter((r) => r.status === 'created').length;
  const updated = report.filter((r) => r.status === 'updated').length;
  out(`${failed ? 'stopped' : 'done'}: ${created} created, ${updated} updated, ${report.length - created - updated} unchanged (${cf.requests} API requests)`);
  if (!failed && created + updated > 0) {
    out(`next: node scripts/edge-db-setup.mjs render-cloud-init --out <file outside the repository>   # then create the host`);
    out('      node scripts/edge-db-setup.mjs hyperdrive-command                                        # then the Hyperdrive config');
  }
  return failed ? 1 : 0;
}

async function renderCloudInitCommand(cf, options, out, repoRoot) {
  // Only the two templates this folder ships: a free path here would let a typo render a stray file.
  const templatePath = (options.template ?? CLOUD_INIT_TEMPLATE).replace(/\\/g, '/');
  if (!RENDER_TEMPLATES.includes(templatePath)) throw new Error(`--template must be one of: ${RENDER_TEMPLATES.join(', ')}`);
  const template = fs.readFileSync(path.join(repoRoot, templatePath), 'utf8');
  if (template.split(TOKEN_PLACEHOLDER).length !== 2) throw new Error(`${templatePath} must carry the ${TOKEN_PLACEHOLDER} placeholder exactly once`);
  const state = await readState(cf);
  if (!state.tunnel) throw new Error(`the tunnel ${TUNNEL_NAME} does not exist yet — run apply first`);
  // Docs: GET …/cfd_tunnel/{id}/token → result is the token itself, a string.
  const token = await cf.get(`${A}/cfd_tunnel/${state.tunnel.id}/token`, 'Fetch the tunnel token');
  const rendered = renderCloudInit(template, token, options.sshFrom);
  fs.mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
  fs.writeFileSync(options.out, rendered, { mode: 0o600 });
  out(`rendered ${path.resolve(options.out)} (${Buffer.byteLength(rendered)} bytes) for tunnel ${state.tunnel.id}`);
  out(options.sshFrom !== undefined
    ? `  inbound: SSH allowed from ${sshCidr(options.sshFrom)} only (also open it on the provider firewall); remove both when done`
    : '  inbound: nothing — the host is sealed; re-render with --ssh-from <ip> if a shell is ever needed');
  out('  the file contains the tunnel token: paste it as the instance launch script, then delete it');
  return 0;
}

async function verify(cf, origin, out, now) {
  const state = await readState(cf);
  const { tunnel, configuration, dns, token, app, policies, policy } = state;
  const checks = [];
  const check = (ok, text) => checks.push({ ok, text });
  check(Boolean(tunnel), tunnel ? `tunnel ${TUNNEL_NAME} exists (${tunnel.id})` : `tunnel ${TUNNEL_NAME} is missing — run apply`);
  if (tunnel) {
    check(tunnel.status === 'healthy', tunnel.status === 'healthy'
      ? 'tunnel is healthy (cloudflared on the host is connected)'
      : `tunnel status is "${tunnel.status ?? 'unknown'}" — cloudflared is not connected: the host is not created yet, the rendered token was wrong, or the host has no outbound route`);
  }
  check(ingressMatches(configuration, origin), ingressMatches(configuration, origin)
    ? `configuration: ${HOSTNAME} → tcp://${origin}:${ORIGIN_PORT}, then http_status:404`
    : `configuration is ${describeIngress(configuration)}, expected tcp://${origin}:${ORIGIN_PORT} behind ${HOSTNAME}`);
  check(dnsMatches(dns, tunnel?.id), dns
    ? (dnsMatches(dns, tunnel?.id) ? `DNS: ${HOSTNAME} CNAME ${dns.content}, proxied` : `DNS: ${HOSTNAME} is ${dns.content}, proxied ${dns.proxied} — must be ${dnsTarget(tunnel?.id ?? '<tunnel id>')} and proxied (Access needs the proxy)`)
    : `DNS: ${HOSTNAME} has no CNAME`);
  check(Boolean(token) && token.enabled !== false, token
    ? (token.enabled === false ? `service token ${SERVICE_TOKEN_NAME} is DISABLED` : `service token ${SERVICE_TOKEN_NAME} exists and is enabled (${token.id})`)
    : `service token ${SERVICE_TOKEN_NAME} is missing`);
  if (token?.expires_at) {
    const expires = new Date(token.expires_at);
    check(expires.getTime() > now().getTime(), `service token expires ${token.expires_at}`);
  }
  check(Boolean(app) && app.domain === HOSTNAME && app.type === 'self_hosted', app
    ? (app.domain === HOSTNAME && app.type === 'self_hosted' ? `Access application ${APP_NAME} secures ${HOSTNAME} (${app.id})` : `Access application ${APP_NAME} is ${app.type} on ${app.domain}`)
    : `Access application ${APP_NAME} is missing`);
  check(policyMatches(policy, token?.id), policy
    ? (policyMatches(policy, token?.id) ? `policy "${POLICY_NAME}": Service Auth, our token only` : `policy "${POLICY_NAME}" is not Service Auth with exactly our token`)
    : `policy "${POLICY_NAME}" is missing`);
  if (app) check(policies.length === 1, policies.length === 1 ? 'the application has exactly one policy' : `the application has ${policies.length} policies — only ours may exist (another one could open the hostname)`);
  for (const item of checks) out(`  ${item.ok ? 'ok  ' : 'FAIL'}  ${item.text}`);
  const failures = checks.filter((item) => !item.ok).length;
  out(failures === 0
    ? 'verify: all checks passed — next is the probe Worker (infra/edge-db/probe), then the Worker deploy with EDGE_DB off'
    : `verify: ${failures} check(s) failed`);
  out('not checked here (needs the zone WAF scope): the [immi-pro] skip rule for this hostname — `cd cloudflare-pro-setup && npm run custom` must show it unchanged');
  return failures === 0 ? 0 : 1;
}

async function rotateToken(cf, options, out, now) {
  const state = await readState(cf);
  if (!state.token) throw new Error(`no service token ${SERVICE_TOKEN_NAME} to rotate — run apply`);
  const graceUntil = new Date(now().getTime() + ROTATION_GRACE_MS).toISOString();
  // Docs: rotate "generates a new Client Secret for a service token and revokes the old one";
  // previous_client_secret_expires_at keeps the old one alive until then (immediate when omitted).
  const rotated = await cf.post(`${A}/access/service_tokens/${state.token.id}/rotate`, { previous_client_secret_expires_at: graceUntil }, 'Rotate the service token');
  if (!rotated?.client_id || !rotated?.client_secret) throw new Error('the rotation response is missing the client id or the client secret');
  writeSecretFile(options.secretsOut, {
    name: SERVICE_TOKEN_NAME,
    service_token_id: state.token.id,
    client_id: rotated.client_id,
    client_secret: rotated.client_secret,
    rotated_at: now().toISOString(),
    previous_secret_valid_until: graceUntil,
    use: `wrangler hyperdrive update <id> --config ${WORKER_CONFIG} --host db-edge.immitrip.com --access-client-id <client_id> --access-client-secret <client_secret>; delete this file afterwards`,
  });
  out(`rotated service token ${state.token.id}; the previous secret keeps working until ${graceUntil}`);
  out(`  new client id + secret written to ${path.resolve(options.secretsOut)} — within the hour, run:`);
  out(`  npx wrangler hyperdrive update <HYPERDRIVE_CONFIG_ID> --config ${WORKER_CONFIG} --host ${HOSTNAME} --access-client-id "$CF_ACCESS_CLIENT_ID" --access-client-secret "$CF_ACCESS_CLIENT_SECRET"`);
  return 0;
}

async function rollback(cf, options, out, err) {
  const state = await readState(cf);
  const steps = [];
  if (state.app && state.policy) steps.push({ label: `policy "${POLICY_NAME}" ${state.policy.id}`, run: () => cf.delete(`${A}/access/apps/${state.app.id}/policies/${state.policy.id}`, 'Delete the policy') });
  if (state.app) steps.push({ label: `Access application ${APP_NAME} ${state.app.id}`, run: () => cf.delete(`${A}/access/apps/${state.app.id}`, 'Delete the Access application') });
  if (state.token) steps.push({ label: `service token ${SERVICE_TOKEN_NAME} ${state.token.id}`, run: () => cf.delete(`${A}/access/service_tokens/${state.token.id}`, 'Delete the service token') });
  if (state.dns) steps.push({ label: `DNS record ${HOSTNAME} ${state.dns.id}`, run: () => cf.delete(`${Z}/dns_records/${state.dns.id}`, 'Delete the DNS record') });
  if (state.tunnel) {
    steps.push({ label: `tunnel configuration of ${state.tunnel.id} (ingress → http_status:404 only)`, run: () => cf.put(`${A}/cfd_tunnel/${state.tunnel.id}/configurations`, { config: { ingress: [{ service: 'http_status:404' }] } }, 'Clear the tunnel configuration') });
    // Docs: DELETE …/connections "Removes a connection (aka Cloudflare Tunnel Connector) from a
    // Cloudflare Tunnel independently of its current state" (all connectors when client_id is
    // omitted); DELETE …/cfd_tunnel/{id}: "The tunnel must have no active connections." A live
    // cloudflared reconnects, which is why the host goes first.
    steps.push({
      label: `tunnel ${TUNNEL_NAME} ${state.tunnel.id} (stop or destroy the host first: a tunnel with active connections cannot be deleted)`,
      run: async () => {
        await cf.delete(`${A}/cfd_tunnel/${state.tunnel.id}/connections`, 'Clean up the tunnel connections');
        await cf.delete(`${A}/cfd_tunnel/${state.tunnel.id}`, 'Delete the tunnel');
      },
    });
  }
  if (steps.length === 0) {
    out('rollback: nothing of ours exists');
    return 0;
  }
  if (!options.yes) {
    out('rollback would delete, in this order:');
    for (const step of steps) out(`  - ${step.label}`);
    out(`nothing was deleted — re-run with --yes (and remember: wrangler hyperdrive delete --config ${WORKER_CONFIG}, the Supabase allowlist and the host are separate steps, see the runbook)`);
    return 2;
  }
  let failed = 0;
  for (const step of steps) {
    try {
      await step.run();
      out(`  deleted ${step.label}`);
    } catch (error) {
      failed += 1;
      err(`  FAILED ${step.label}: ${error.message}`);
    }
  }
  const after = await readState(cf);
  const remaining = [after.tunnel && 'tunnel', after.dns && 'DNS record', after.token && 'service token', after.app && 'Access application'].filter(Boolean);
  if (remaining.length) err(`still present after rollback: ${remaining.join(', ')}`);
  return failed === 0 && remaining.length === 0 ? 0 : 1;
}

// ---------------------------------------------------------------------------------------------
// Entry
// ---------------------------------------------------------------------------------------------

function parseArgs(argv) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`${arg} needs a value`);
      return argv[++i];
    };
    if (arg === '--secrets-out') options.secretsOut = value();
    else if (arg === '--out') options.out = value();
    else if (arg === '--origin') options.origin = value();
    else if (arg === '--ssh-from') options.sshFrom = value();
    else if (arg === '--template') options.template = value();
    else if (arg === '--yes') options.yes = true;
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
    else positional.push(arg);
  }
  return { command: positional[0] ?? 'plan', options };
}

export async function run(argv, io = {}) {
  const out = io.stdout ?? ((line) => process.stdout.write(`${line}\n`));
  const err = io.stderr ?? ((line) => process.stderr.write(`${line}\n`));
  const env = io.env ?? process.env;
  const repoRoot = io.repoRoot ?? REPO_ROOT;
  const now = io.now ?? (() => new Date());
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    err(`${error.message}\n${USAGE}`);
    return 2;
  }
  const { command, options } = parsed;
  if (!COMMANDS.includes(command)) {
    err(`unknown command ${command}\n${USAGE}`);
    return 2;
  }

  // Everything that can be refused is refused before a token is read or a request is made.
  let origin;
  try {
    origin = parseOrigin(options.origin);
    if (command === 'render-cloud-init') {
      if (!options.out) throw new Error('render-cloud-init needs --out <file> (outside the repository: the rendered file holds the tunnel token)');
      refuseInsideRepo(options.out, repoRoot, 'the rendered cloud-init');
      if (options.sshFrom !== undefined) sshCidr(options.sshFrom);
    }
    if ((command === 'apply' || command === 'rotate-token') && options.secretsOut) refuseInsideRepo(options.secretsOut, repoRoot, 'the secrets file');
    if (command === 'rotate-token' && !options.secretsOut) throw new Error('rotate-token needs --secrets-out <file> (outside the repository)');
  } catch (error) {
    err(`refused: ${error.message}`);
    return 2;
  }

  if (command === 'hyperdrive-command') {
    for (const line of hyperdriveCommands(origin)) out(line);
    return 0;
  }

  let token;
  try {
    token = readToken(env, repoRoot);
  } catch (error) {
    err(error.message);
    return 2;
  }
  const readOnly = command === 'plan' || command === 'verify' || (command === 'rollback' && !options.yes);
  const cf = new CloudflareApi({ token, readOnly, fetchImpl: io.fetch ?? globalThis.fetch, sleep: io.sleep ?? defaultSleep });

  try {
    switch (command) {
      case 'plan': return await plan(cf, origin, out);
      case 'apply': return await apply(cf, origin, options, out, err, now);
      case 'render-cloud-init': return await renderCloudInitCommand(cf, options, out, repoRoot);
      case 'verify': return await verify(cf, origin, out, now);
      case 'rotate-token': return await rotateToken(cf, options, out, now);
      case 'rollback': return await rollback(cf, options, out, err);
      default: return 2;
    }
  } catch (error) {
    err(`failed: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).then((code) => process.exit(code));
}
