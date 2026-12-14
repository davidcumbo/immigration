#!/usr/bin/env node
/**
 * Cloud Agent secrets bootstrap.
 *
 * Environment secrets are injected only at agent boot. Long-lived VMs that
 * started before a secret was added (or that never received it) will not see
 * it mid-session. This script:
 *
 *   --materialize   write gitignored .mcp.json + fill .env Vite keys from env
 *                   (Turnstile sitekey: env, else Cloudflare widgets API)
 *   --check         print presence (never values); exit 0 if SQL token present
 *   --require-sql   like --check but exit 2 when SUPABASE_ACCESS_TOKEN is missing
 *
 * Never prints secret values.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MCP_PATH = path.join(ROOT, '.mcp.json');
const ENV_PATH = path.join(ROOT, '.env');
const WRANGLER_WORKER = path.join(ROOT, 'wrangler.worker.jsonc');

const REQUIRED_SQL = 'SUPABASE_ACCESS_TOKEN';
const REQUIRED_WEB = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'];
/** Public Turnstile sitekey — required for AuthPage; filled from CF widgets when missing in env. */
const TURNSTILE_WEB = 'VITE_TURNSTILE_SITE_KEY';
const OPTIONAL = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_TOKEN_ALT'];

const DEFAULT_CF_ACCOUNT_ID = '17c5b1e08e1e88ce1d6490ab28ddc4a3';
const TURNSTILE_WIDGETS_URL = (accountId) =>
  `https://api.cloudflare.com/client/v4/accounts/${accountId}/challenges/widgets`;

function present(name) {
  const v = process.env[name];
  return Boolean(v && String(v).trim());
}

/** Read account_id from wrangler.worker.jsonc without a JSONC parser dependency. */
export function readCloudflareAccountId(root = ROOT) {
  const fromEnv = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  if (fromEnv) return fromEnv;
  try {
    const text = fs.readFileSync(path.join(root, 'wrangler.worker.jsonc'), 'utf8');
    const m = text.match(/"account_id"\s*:\s*"([a-f0-9]{32})"/i);
    if (m) return m[1];
  } catch { /* missing file */ }
  return DEFAULT_CF_ACCOUNT_ID;
}

/**
 * Prefer the widget that lists immitrip.com (or app.immitrip.com); else the first sitekey.
 * @param {Array<{ sitekey?: string, domains?: string[] }>} widgets
 */
export function pickTurnstileSiteKey(widgets) {
  if (!Array.isArray(widgets) || widgets.length === 0) return null;
  const preferred = widgets.find((w) =>
    Array.isArray(w?.domains)
    && w.domains.some((d) => String(d).toLowerCase() === 'immitrip.com'
      || String(d).toLowerCase() === 'app.immitrip.com'),
  );
  const sitekey = (preferred || widgets[0])?.sitekey;
  if (typeof sitekey !== 'string' || !sitekey.startsWith('0x') || sitekey.length < 10) return null;
  return sitekey;
}

/**
 * Resolve the public Turnstile sitekey for .env / Vite builds.
 * Order: process env → Cloudflare Turnstile widgets API (needs CLOUDFLARE_API_TOKEN).
 *
 * @param {{ env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch, accountId?: string }} [opts]
 * @returns {Promise<{ sitekey: string, source: 'env' | 'cloudflare' } | { sitekey: null, source: 'missing', detail?: string }>}
 */
export async function resolveTurnstileSiteKey(opts = {}) {
  const env = opts.env || process.env;
  const fromEnv = env.VITE_TURNSTILE_SITE_KEY?.trim();
  if (fromEnv && fromEnv.startsWith('0x') && fromEnv.length >= 10) {
    return { sitekey: fromEnv, source: 'env' };
  }
  const token = (env.CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_API_TOKEN_ALT || env.CF_API_TOKEN || '').trim();
  if (!token) {
    return { sitekey: null, source: 'missing', detail: 'no CLOUDFLARE_API_TOKEN for widgets lookup' };
  }
  const accountId = opts.accountId || readCloudflareAccountId();
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return { sitekey: null, source: 'missing', detail: 'fetch unavailable' };
  }
  try {
    const response = await fetchImpl(TURNSTILE_WIDGETS_URL(accountId), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      return { sitekey: null, source: 'missing', detail: `widgets HTTP ${response.status}` };
    }
    const body = await response.json();
    const sitekey = pickTurnstileSiteKey(body?.result);
    if (!sitekey) {
      return { sitekey: null, source: 'missing', detail: 'no usable Turnstile widget sitekey' };
    }
    return { sitekey, source: 'cloudflare' };
  } catch (err) {
    return { sitekey: null, source: 'missing', detail: err instanceof Error ? err.message : 'widgets fetch failed' };
  }
}

function rewriteEnvKeys(existing, updates) {
  const drop = new Set(Object.keys(updates));
  const lines = existing.split(/\r?\n/).filter((line) => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return true;
    const key = t.split('=', 1)[0];
    return !drop.has(key);
  });
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  for (const [key, value] of Object.entries(updates)) {
    if (value) lines.push(`${key}=${value}`);
  }
  lines.push('');
  return lines.join('\n');
}

export async function materialize(opts = {}) {
  const env = opts.env || process.env;
  const token = env.SUPABASE_ACCESS_TOKEN?.trim();
  if (token) {
    const mcp = {
      mcpServers: {
        supabase: {
          env: { SUPABASE_ACCESS_TOKEN: token },
        },
      },
    };
    fs.writeFileSync(MCP_PATH, `${JSON.stringify(mcp, null, 2)}\n`, { mode: 0o600 });
    try { fs.chmodSync(MCP_PATH, 0o600); } catch { /* best effort */ }
    console.log('cloud-agent-secrets: wrote .mcp.json (SUPABASE_ACCESS_TOKEN present)');
  } else {
    console.log('cloud-agent-secrets: skip .mcp.json (SUPABASE_ACCESS_TOKEN missing in this process)');
  }

  const url = env.VITE_SUPABASE_URL?.trim();
  const anon = env.VITE_SUPABASE_ANON_KEY?.trim();
  const turnstileResolved = await resolveTurnstileSiteKey({ env, fetchImpl: opts.fetchImpl });
  const turnstile = turnstileResolved.sitekey;

  if (url && anon) {
    let existing = '';
    try { existing = fs.readFileSync(ENV_PATH, 'utf8'); } catch { /* new */ }
    const updates = {
      VITE_SUPABASE_URL: url,
      VITE_SUPABASE_ANON_KEY: anon,
      VITE_TURNSTILE_SITE_KEY: turnstile || '',
    };
    fs.writeFileSync(ENV_PATH, rewriteEnvKeys(existing, updates), { mode: 0o600 });
    try { fs.chmodSync(ENV_PATH, 0o600); } catch { /* best effort */ }
    if (turnstile) {
      console.log(
        `cloud-agent-secrets: wrote .env Vite Supabase + Turnstile keys (Turnstile from ${turnstileResolved.source})`,
      );
    } else {
      console.log(
        `cloud-agent-secrets: wrote .env Vite Supabase keys (Turnstile missing: ${turnstileResolved.detail || 'unavailable'})`,
      );
      console.log(
        'cloud-agent-secrets: WARNING — without VITE_TURNSTILE_SITE_KEY, web-build-smoke refuses deploy and Auth login/signup fail closed',
      );
    }
  } else {
    console.log('cloud-agent-secrets: skip .env Vite keys (VITE_SUPABASE_* missing in this process)');
  }
}

function check({ requireSql }) {
  const rows = [
    ...REQUIRED_WEB.map((name) => [name, present(name), 'web']),
    [TURNSTILE_WEB, present(TURNSTILE_WEB), 'web'],
    [REQUIRED_SQL, present(REQUIRED_SQL), 'sql'],
    ...OPTIONAL.map((name) => [name, present(name), 'optional']),
  ];
  for (const [name, ok, kind] of rows) {
    console.log(`${ok ? 'OK' : 'MISSING'}\t${kind}\t${name}`);
  }
  const hasMcp = fs.existsSync(MCP_PATH);
  console.log(`${hasMcp ? 'OK' : 'MISSING'}\tfile\t.mcp.json`);
  if (requireSql && !present(REQUIRED_SQL)) {
    console.error('cloud-agent-secrets: SUPABASE_ACCESS_TOKEN missing in THIS process.');
    console.error('Spawn Task { machine: { type: "new_cloud_vm", environment_id: <this env> } } — secrets inject at boot only.');
    process.exit(2);
  }
}

const IS_ENTRY = Boolean(process.argv[1])
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (IS_ENTRY) {
  const args = new Set(process.argv.slice(2));
  if (args.has('--materialize')) {
    await materialize();
  }
  if (args.has('--check') || args.has('--require-sql') || args.size === 0) {
    check({ requireSql: args.has('--require-sql') });
  }
}
