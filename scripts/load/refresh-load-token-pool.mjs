#!/usr/bin/env node
/**
 * Re-mint access tokens for existing load-ramp-* accounts (no user create).
 * JWT lifetime on this project is ~50m — refresh immediately before a soak.
 *
 *   node scripts/load/refresh-load-token-pool.mjs --count 80
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const REF = 'aqntoiismiwfjnknjhyk';
const URL = `https://${REF}.supabase.co`;
const OUT = path.join(HERE, 'out/load-tokens.json');

function readAccessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  const raw = JSON.parse(fs.readFileSync(path.join(REPO, '.mcp.json'), 'utf8'));
  const token = raw?.mcpServers?.supabase?.env?.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('SUPABASE_ACCESS_TOKEN missing');
  return token;
}

async function serviceRole() {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) return process.env.SUPABASE_SERVICE_ROLE_KEY;
  const access = readAccessToken();
  const response = await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, {
    headers: { Authorization: `Bearer ${access}`, Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`api-keys ${response.status}`);
  const keys = await response.json();
  const service = (Array.isArray(keys) ? keys : []).find((k) => k?.name === 'service_role' || k?.tags?.includes('service_role'));
  const key = service?.api_key || service?.key || service?.secret;
  if (!key) throw new Error('service_role missing');
  return key;
}

async function refreshOne(key, index) {
  const email = `load-ramp-${String(index).padStart(3, '0')}@himmih.internal`;
  const link = await fetch(`${URL}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'magiclink', email }),
  });
  const linkBody = await link.json().catch(() => ({}));
  if (!link.ok) throw new Error(`generate_link ${email}: ${link.status}`);
  const tokenHash = linkBody?.hashed_token || linkBody?.properties?.hashed_token;
  if (!tokenHash) throw new Error(`no hash for ${email}`);
  const verify = await fetch(`${URL}/auth/v1/verify`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'magiclink', token_hash: tokenHash }),
  });
  const body = await verify.json().catch(() => ({}));
  if (!verify.ok || !body.access_token) throw new Error(`verify ${email}: ${verify.status}`);
  return { email, access_token: body.access_token, user_id: body.user?.id || null };
}

async function main() {
  let count = 80;
  for (let i = 0; i < process.argv.length; i += 1) {
    if (process.argv[i] === '--count') count = Math.max(1, Math.min(200, Number(process.argv[++i]) || 80));
  }
  const key = await serviceRole();
  const tokens = [];
  for (let i = 0; i < count; i += 1) {
    let lastErr = null;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        const row = await refreshOne(key, i);
        tokens.push(row);
        process.stderr.write(`[refresh] ${i + 1}/${count} ${row.email}\n`);
        lastErr = null;
        break;
      } catch (error) {
        lastErr = error;
        const wait = /429/.test(String(error.message)) ? 15_000 * (attempt + 1) : 1_000 * (attempt + 1);
        process.stderr.write(`[refresh] retry ${i}: ${error.message}; sleep ${wait}ms\n`);
        await new Promise((r) => setTimeout(r, wait));
      }
    }
    if (lastErr) {
      fs.mkdirSync(path.dirname(OUT), { recursive: true });
      fs.writeFileSync(OUT, `${JSON.stringify({ generatedAt: new Date().toISOString(), count: tokens.length, partial: true, tokens }, null, 2)}\n`);
      throw lastErr;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify({ generatedAt: new Date().toISOString(), count: tokens.length, tokens }, null, 2)}\n`);
  process.stderr.write(`[refresh] wrote ${tokens.length} tokens → ${OUT}\n`);
}

main().catch((error) => {
  console.error('[refresh]', error.message || error);
  process.exit(1);
});
