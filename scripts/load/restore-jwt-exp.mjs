#!/usr/bin/env node
/**
 * Restore auth config after a wide-pool refresh left jwt_exp / rate_limit_verify raised.
 * Reads scripts/load/out/jwt-exp-restore.json written by refresh-load-token-pool.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const REF = 'aqntoiismiwfjnknjhyk';
const FILE = path.join(HERE, 'out/jwt-exp-restore.json');

function readAccessToken() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  const raw = JSON.parse(fs.readFileSync(path.join(REPO, '.mcp.json'), 'utf8'));
  const token = raw?.mcpServers?.supabase?.env?.SUPABASE_ACCESS_TOKEN;
  if (!token) throw new Error('SUPABASE_ACCESS_TOKEN missing');
  return token;
}

async function main() {
  if (!fs.existsSync(FILE)) {
    console.error('[restore-jwt] nothing to restore');
    return;
  }
  const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  // Always restore product defaults. A second refresh can snapshot a raised
  // jwt_exp as "previous" — never write that back as the live config.
  const patch = { jwt_exp: 3600, rate_limit_verify: 30 };
  console.error(`[restore-jwt] audit snapshot was ${JSON.stringify({
    previousJwtExp: saved.previousJwtExp,
    previousRateLimitVerify: saved.previousRateLimitVerify,
    raisedTo: saved.raisedTo,
  })}`);
  const access = readAccessToken();
  const response = await fetch(`https://api.supabase.com/v1/projects/${REF}/config/auth`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${access}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(patch),
  });
  if (!response.ok) {
    throw new Error(`PATCH ${response.status}: ${(await response.text()).slice(0, 200)}`);
  }
  fs.unlinkSync(FILE);
  console.error(`[restore-jwt] restored ${JSON.stringify(patch)}`);
}

main().catch((error) => {
  console.error('[restore-jwt]', error.message || error);
  process.exit(1);
});
