#!/usr/bin/env node
/**
 * Cloud Agent secrets bootstrap.
 *
 * Environment secrets are injected only at agent boot. Long-running VMs that
 * started before a secret was added (or that never received it) will not see
 * it mid-session. This script:
 *
 *   --materialize   write gitignored .mcp.json + fill .env Vite keys from env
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

const REQUIRED_SQL = 'SUPABASE_ACCESS_TOKEN';
const REQUIRED_WEB = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'];
const OPTIONAL_WEB = ['VITE_TURNSTILE_SITE_KEY'];
const OPTIONAL = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_TOKEN_ALT'];

function present(name) {
  const v = process.env[name];
  return Boolean(v && String(v).trim());
}

function materialize() {
  const token = process.env.SUPABASE_ACCESS_TOKEN?.trim();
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

  const url = process.env.VITE_SUPABASE_URL?.trim();
  const anon = process.env.VITE_SUPABASE_ANON_KEY?.trim();
  const turnstile = process.env.VITE_TURNSTILE_SITE_KEY?.trim();
  if (url && anon) {
    let existing = '';
    try { existing = fs.readFileSync(ENV_PATH, 'utf8'); } catch { /* new */ }
    const drop = new Set([...REQUIRED_WEB, ...OPTIONAL_WEB]);
    const lines = existing.split(/\r?\n/).filter((line) => {
      const t = line.trim();
      if (!t || t.startsWith('#')) return true;
      const key = t.split('=', 1)[0];
      return !drop.has(key);
    });
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    lines.push(`VITE_SUPABASE_URL=${url}`);
    lines.push(`VITE_SUPABASE_ANON_KEY=${anon}`);
    if (turnstile) lines.push(`VITE_TURNSTILE_SITE_KEY=${turnstile}`);
    lines.push('');
    fs.writeFileSync(ENV_PATH, lines.join('\n'), { mode: 0o600 });
    try { fs.chmodSync(ENV_PATH, 0o600); } catch { /* best effort */ }
    console.log(
      turnstile
        ? 'cloud-agent-secrets: wrote .env Vite Supabase + Turnstile keys from environment'
        : 'cloud-agent-secrets: wrote .env Vite Supabase keys from environment (Turnstile missing in process)',
    );
  } else {
    console.log('cloud-agent-secrets: skip .env Vite keys (VITE_SUPABASE_* missing in this process)');
  }
}

function check({ requireSql }) {
  const rows = [
    ...REQUIRED_WEB.map((name) => [name, present(name), 'web']),
    ...OPTIONAL_WEB.map((name) => [name, present(name), 'web-optional']),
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

const args = new Set(process.argv.slice(2));
if (args.has('--materialize')) materialize();
if (args.has('--check') || args.has('--require-sql') || args.size === 0) {
  check({ requireSql: args.has('--require-sql') });
}
