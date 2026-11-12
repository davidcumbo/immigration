#!/usr/bin/env node
/**
 * Re-mint access tokens for existing load-ramp-* accounts (no user create).
 *
 * Auth already holds ~778k load-ramp users:
 *   load-ramp-00000 … load-ramp-99999  (5 digits, 100k)
 *   load-ramp-100000 …                (6 digits)
 *
 * JWT lifetime is normally ~1h — this script can temporarily raise jwt_exp so a
 * wide pool stays valid through mint + soak. Restores the previous value after.
 *
 *   node scripts/load/refresh-load-token-pool.mjs --count 25000
 *   node scripts/load/refresh-load-token-pool.mjs --count 25000 --concurrency 12
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const REF = 'aqntoiismiwfjnknjhyk';
const URL = `https://${REF}.supabase.co`;
const OUT = path.join(HERE, 'out/load-tokens.json');
const MANAGEMENT = 'https://api.supabase.com';

/** Prefer the 100k 5-digit series, then the 6-digit series. */
export function emailForIndex(index) {
  if (!Number.isInteger(index) || index < 0) throw new TypeError('index must be ≥ 0');
  if (index < 100_000) return `load-ramp-${String(index).padStart(5, '0')}@himmih.internal`;
  return `load-ramp-${index}@himmih.internal`;
}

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
  const response = await fetch(`${MANAGEMENT}/v1/projects/${REF}/api-keys`, {
    headers: { Authorization: `Bearer ${access}`, Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`api-keys ${response.status}`);
  const keys = await response.json();
  const service = (Array.isArray(keys) ? keys : []).find((k) => k?.name === 'service_role' || k?.tags?.includes('service_role'));
  const key = service?.api_key || service?.key || service?.secret;
  if (!key) throw new Error('service_role missing');
  return key;
}

async function getAuthConfig(access) {
  const response = await fetch(`${MANAGEMENT}/v1/projects/${REF}/config/auth`, {
    headers: { Authorization: `Bearer ${access}`, Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`config/auth GET ${response.status}`);
  return response.json();
}

async function patchAuthConfig(access, body) {
  const response = await fetch(`${MANAGEMENT}/v1/projects/${REF}/config/auth`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${access}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`config/auth PATCH ${response.status}: ${text.slice(0, 200)}`);
  }
}

async function refreshOne(key, index) {
  const email = emailForIndex(index);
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

function parseArgs(argv) {
  let count = 10_000;
  // GoTrue verify is easy to trip; 4 workers + pacing ≈ sustainable after rate_limit_verify raise.
  let concurrency = 4;
  let paceMs = 250;
  let raiseJwtExp = 28_800; // 8h — covers mint + multi-step soak
  let restoreJwt = true;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--count') count = Math.max(1, Math.min(100_000, Number(argv[++i]) || count));
    else if (a === '--concurrency') concurrency = Math.max(1, Math.min(32, Number(argv[++i]) || concurrency));
    else if (a === '--pace-ms') paceMs = Math.max(0, Math.min(5_000, Number(argv[++i]) || paceMs));
    else if (a === '--jwt-exp') raiseJwtExp = Math.max(3600, Math.min(86_400, Number(argv[++i]) || raiseJwtExp));
    else if (a === '--no-raise-jwt') {
      raiseJwtExp = 0;
      restoreJwt = false;
    }
  }
  return { count, concurrency, paceMs, raiseJwtExp, restoreJwt };
}

function writeOut(tokens, extra = {}) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify({
    generatedAt: new Date().toISOString(),
    count: tokens.length,
    tokens,
    ...extra,
  }, null, 2)}\n`);
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  const access = readAccessToken();
  const key = await serviceRole();

  const authBefore = await getAuthConfig(access);
  const restoreAuth = {
    jwt_exp: Number(authBefore.jwt_exp) || 3600,
    rate_limit_verify: Number(authBefore.rate_limit_verify) || 30,
  };
  const authPatch = {};
  if (flags.raiseJwtExp > 0 && restoreAuth.jwt_exp !== flags.raiseJwtExp) {
    authPatch.jwt_exp = flags.raiseJwtExp;
  }
  // Default GoTrue verify budget is ~30/h — far too low for a multi-k pool mint.
  const verifyBudget = Math.max(flags.count + 1_000, 10_000);
  if (restoreAuth.rate_limit_verify < verifyBudget) {
    authPatch.rate_limit_verify = verifyBudget;
  }
  if (Object.keys(authPatch).length) {
    process.stderr.write(`[refresh] auth config → ${JSON.stringify(authPatch)}\n`);
    await patchAuthConfig(access, authPatch);
  }

  const tokens = new Array(flags.count);
  let next = 0;
  let done = 0;
  let failures = 0;

  async function worker() {
    while (true) {
      const i = next;
      next += 1;
      if (i >= flags.count) return;
      let lastErr = null;
      for (let attempt = 0; attempt < 8; attempt += 1) {
        try {
          tokens[i] = await refreshOne(key, i);
          lastErr = null;
          break;
        } catch (error) {
          lastErr = error;
          const wait = /429/.test(String(error.message))
            ? 8_000 * (attempt + 1)
            : 1_000 * (attempt + 1);
          process.stderr.write(`[refresh] retry ${i} a${attempt + 1}: ${error.message}; sleep ${wait}ms\n`);
          await new Promise((r) => setTimeout(r, wait));
        }
      }
      done += 1;
      if (lastErr) {
        failures += 1;
        tokens[i] = null;
        process.stderr.write(`[refresh] FAIL ${i} ${emailForIndex(i)}: ${lastErr.message}\n`);
      } else if (done % 50 === 0 || done === flags.count) {
        process.stderr.write(`[refresh] ${done}/${flags.count} ok=${done - failures} fail=${failures}\n`);
      }
      if (done % 200 === 0) {
        writeOut(tokens.filter(Boolean), {
          partial: true,
          requested: flags.count,
          failures,
          progress: done,
        });
      }
      if (flags.paceMs > 0) await new Promise((r) => setTimeout(r, flags.paceMs));
    }
  }

  try {
    await Promise.all(Array.from({ length: flags.concurrency }, () => worker()));
    const compact = tokens.filter(Boolean);
    writeOut(compact, {
      partial: compact.length < flags.count,
      requested: flags.count,
      failures,
      emailSeries: '5-digit then 6-digit',
      jwtExpRaisedTo: flags.raiseJwtExp || undefined,
      previousJwtExp: restoreAuth.jwt_exp,
      previousRateLimitVerify: restoreAuth.rate_limit_verify,
    });
    process.stderr.write(`[refresh] wrote ${compact.length}/${flags.count} tokens → ${OUT}\n`);
    if (compact.length < Math.min(100, flags.count)) {
      throw new Error(`only ${compact.length} tokens minted (need a usable pool)`);
    }
  } finally {
    // Keep raised jwt_exp + verify budget until soak finishes; orch restores via restore-jwt-exp.mjs.
    fs.writeFileSync(
      path.join(HERE, 'out/jwt-exp-restore.json'),
      `${JSON.stringify({
        previousJwtExp: restoreAuth.jwt_exp,
        previousRateLimitVerify: restoreAuth.rate_limit_verify,
        raisedTo: authPatch,
        at: new Date().toISOString(),
      }, null, 2)}\n`,
    );
    process.stderr.write(`[refresh] auth overrides left in place; restore → out/jwt-exp-restore.json\n`);
  }
}

main().catch((error) => {
  console.error('[refresh]', error.message || error);
  process.exit(1);
});
