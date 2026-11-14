#!/usr/bin/env node
/**
 * Mint a short-lived Supabase access token for an authorized production load ramp.
 *
 * Reads the service-role key from .mcp.json (gitignored). Creates/updates a dedicated
 * load-test account and returns ONE access_token on stdout (nothing else).
 *
 *   node scripts/load/mint-load-token.mjs
 *   LOAD_AUTH_TOKEN=$(node scripts/load/mint-load-token.mjs)
 *
 * Email: load-ramp@himmih.internal  (fixed; not a real inbox)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const REF = 'aqntoiismiwfjnknjhyk';
const URL = `https://${REF}.supabase.co`;
const EMAIL = 'load-ramp@himmih.internal';

function readAccessToken() {
  const file = path.join(REPO, '.mcp.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const token = raw?.mcpServers?.supabase?.env?.SUPABASE_ACCESS_TOKEN
    || process.env.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('SUPABASE_ACCESS_TOKEN missing from .mcp.json');
  return token;
}

async function readServiceRole() {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) return process.env.SUPABASE_SERVICE_ROLE_KEY;
  const access = readAccessToken();
  const response = await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`, {
    headers: { Authorization: `Bearer ${access}`, Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`api-keys ${response.status}`);
  const keys = await response.json();
  const service = (Array.isArray(keys) ? keys : []).find((k) => k?.name === 'service_role' || k?.tags?.includes('service_role'));
  const key = service?.api_key || service?.key || service?.secret;
  if (!key) throw new Error('service_role key not returned by Management API');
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

async function main() {
  const key = await readServiceRole();
  const password = `Lr$${randomBytes(24).toString('base64url')}`;

  // Create or update the load-test user (admin API).
  let userId = null;
  const byEmail = await admin(
    `/auth/v1/admin/users?email=${encodeURIComponent(EMAIL)}&page=1&per_page=5`,
    { method: 'GET' },
    key,
  );
  if (byEmail.ok && Array.isArray(byEmail.json?.users)) {
    const existing = byEmail.json.users.find((u) => u.email === EMAIL);
    if (existing) userId = existing.id;
  }
  if (!userId) {
    // Paginated scan fallback — email filter is not always honoured.
    for (let page = 1; page <= 20 && !userId; page++) {
      const listed = await admin(`/auth/v1/admin/users?page=${page}&per_page=200`, { method: 'GET' }, key);
      if (!listed.ok || !Array.isArray(listed.json?.users) || listed.json.users.length === 0) break;
      const existing = listed.json.users.find((u) => u.email === EMAIL);
      if (existing) userId = existing.id;
    }
  }
  if (!userId) {
    const created = await admin('/auth/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        email: EMAIL,
        password,
        email_confirm: true,
        user_metadata: { load_ramp: true },
      }),
    }, key);
    if (!created.ok && created.json?.error_code === 'email_exists') {
      // Race / filter miss: resolve via generate_link which still works for existing emails.
      userId = 'existing';
    } else if (!created.ok) {
      throw new Error(`create user failed ${created.status}: ${created.text.slice(0, 200)}`);
    } else {
      userId = created.json?.id;
    }
  }
  if (userId && userId !== 'existing') {
    const updated = await admin(`/auth/v1/admin/users/${userId}`, {
      method: 'PUT',
      body: JSON.stringify({ password, email_confirm: true }),
    }, key);
    if (!updated.ok) throw new Error(`update user failed ${updated.status}: ${updated.text.slice(0, 200)}`);
  }

  // Password grant is blocked by Turnstile on this project — mint a magiclink via Admin
  // and verify it server-side (no captcha).
  const link = await admin('/auth/v1/admin/generate_link', {
    method: 'POST',
    body: JSON.stringify({ type: 'magiclink', email: EMAIL }),
  }, key);
  if (!link.ok) throw new Error(`generate_link failed ${link.status}: ${link.text.slice(0, 200)}`);
  const tokenHash = link.json?.hashed_token
    || link.json?.properties?.hashed_token
    || link.json?.email_otp;
  if (!tokenHash) throw new Error(`generate_link missing hash: ${link.text.slice(0, 200)}`);

  const verify = await fetch(`${URL}/auth/v1/verify`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'magiclink', token_hash: tokenHash }),
  });
  const body = await verify.json();
  if (!verify.ok || !body.access_token) {
    throw new Error(`verify failed ${verify.status}: ${JSON.stringify(body).slice(0, 200)}`);
  }
  process.stdout.write(String(body.access_token));
}

main().catch((error) => {
  console.error('[mint-load-token]', error.message || error);
  process.exit(1);
});
