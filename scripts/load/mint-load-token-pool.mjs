#!/usr/bin/env node
/**
 * Mint N load-ramp access tokens (one account each) for an authorized multi-user prod soak.
 * Writes JSON array to scripts/load/out/load-tokens.json (gitignored via out/).
 *
 *   node scripts/load/mint-load-token-pool.mjs --count 40
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const REF = 'aqntoiismiwfjnknjhyk';
const URL = `https://${REF}.supabase.co`;
const OUT = path.join(HERE, 'out/load-tokens.json');

function readAccessToken() {
  const raw = JSON.parse(fs.readFileSync(path.join(REPO, '.mcp.json'), 'utf8'));
  const token = raw?.mcpServers?.supabase?.env?.SUPABASE_ACCESS_TOKEN || process.env.SUPABASE_ACCESS_TOKEN;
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

async function admin(pathname, init, key) {
  const response = await fetch(`${URL}${pathname}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* */ }
  return { ok: response.ok, status: response.status, json, text };
}

async function mintOne(key, index) {
  const email = `load-ramp-${String(index).padStart(3, '0')}@himmih.internal`;
  const password = `Lr$${randomBytes(18).toString('base64url')}`;
  const created = await admin('/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { load_ramp: true } }),
  }, key);
  if (!created.ok && created.status !== 422) {
    // update path: generate link still works if user exists
    const listed = await admin(`/auth/v1/admin/users?email=${encodeURIComponent(email)}`, { method: 'GET' }, key);
    const id = listed.json?.users?.[0]?.id || listed.json?.[0]?.id;
    if (id) {
      await admin(`/auth/v1/admin/users/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ password, email_confirm: true }),
      }, key);
    }
  }
  const link = await admin('/auth/v1/admin/generate_link', {
    method: 'POST',
    body: JSON.stringify({ type: 'magiclink', email }),
  }, key);
  if (!link.ok) throw new Error(`generate_link ${email}: ${link.status} ${link.text.slice(0, 120)}`);
  const tokenHash = link.json?.hashed_token || link.json?.properties?.hashed_token;
  if (!tokenHash) throw new Error(`no hash for ${email}`);
  const verify = await fetch(`${URL}/auth/v1/verify`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'magiclink', token_hash: tokenHash }),
  });
  const body = await verify.json();
  if (!verify.ok || !body.access_token) throw new Error(`verify ${email}: ${verify.status}`);
  return { email, access_token: body.access_token, user_id: body.user?.id || null };
}

async function main() {
  let count = 40;
  for (let i = 0; i < process.argv.length; i += 1) {
    if (process.argv[i] === '--count') count = Math.max(1, Math.min(200, Number(process.argv[++i]) || 40));
  }
  const key = await serviceRole();
  const tokens = [];
  for (let i = 0; i < count; i += 1) {
    let lastErr = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const row = await mintOne(key, i);
        tokens.push(row);
        process.stderr.write(`[pool] ${i + 1}/${count} ${row.email}\n`);
        lastErr = null;
        break;
      } catch (error) {
        lastErr = error;
        // GoTrue rate-limits hard under pool mint; long backoff is required for ≥80 tokens.
        const wait = /429/.test(String(error.message)) ? 20_000 * (attempt + 1) : 2_000 * (attempt + 1);
        process.stderr.write(`[pool] retry ${i} attempt ${attempt + 1}: ${error.message}; sleep ${wait}ms\n`);
        await new Promise((r) => setTimeout(r, wait));
      }
    }
    if (lastErr) {
      fs.mkdirSync(path.dirname(OUT), { recursive: true });
      fs.writeFileSync(OUT, `${JSON.stringify({ generatedAt: new Date().toISOString(), count: tokens.length, partial: true, tokens }, null, 2)}\n`);
      throw lastErr;
    }
    // Soft pacing so GoTrue verify does not 429/403 the whole pool.
    await new Promise((r) => setTimeout(r, 2_500));
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify({ generatedAt: new Date().toISOString(), count: tokens.length, tokens }, null, 2)}\n`);
  process.stderr.write(`[pool] wrote ${OUT}\n`);
}

main().catch((error) => {
  console.error('[mint-pool]', error.message || error);
  process.exit(1);
});
