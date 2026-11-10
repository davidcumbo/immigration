#!/usr/bin/env node
/**
 * Burst /api/home/page with soak HMAC to see which 4xx appears under shared identity.
 *   node scripts/soak/probe-home-burst.mjs --parallel 80
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHmac } from 'node:crypto';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ACCOUNT = '17c5b1e08e1e88ce1d6490ab28ddc4a3';

function readCfToken() {
  if (process.env.CF_API_TOKEN) return process.env.CF_API_TOKEN;
  for (const line of fs.readFileSync(path.join(REPO, '.env'), 'utf8').split('\n')) {
    const m = /^\s*CF_API_TOKEN\s*=\s*(.*)\s*$/.exec(line);
    if (m) return m[1].replace(/^["']|["']$/g, '');
  }
  throw new Error('CF_API_TOKEN missing');
}

function readSigningSecret() {
  // Prefer temp file used by soak deploys; else wrangler secret is not readable — skip HMAC.
  const p = path.join(process.env.TEMP || '/tmp', 'himmih-signing-secret.txt');
  if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8').trim();
  return process.env.SIGNING_SECRET || '';
}

function mintSoakHeader(secret) {
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac('sha256', secret).update(`soak:${t}`).digest('hex');
  return `t=${t},v1=${v1}`;
}

async function cf(method, apiPath, body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${apiPath}`, {
    method,
    headers: { Authorization: `Bearer ${readCfToken()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!json.success) throw new Error(JSON.stringify(json.errors || json).slice(0, 200));
  return json.result;
}

async function main() {
  let parallel = 80;
  for (let i = 0; i < process.argv.length; i += 1) {
    if (process.argv[i] === '--parallel') parallel = Number(process.argv[++i]) || 80;
  }
  const raw = JSON.parse(fs.readFileSync(path.join(REPO, 'scripts/load/out/load-tokens.json'), 'utf8'));
  const token = raw.tokens[0].access_token || raw.tokens[0];
  const secret = readSigningSecret();
  await cf('POST', `/accounts/${ACCOUNT}/workers/scripts/immigration/subdomain`, { enabled: true, previews_enabled: true });
  const sub = await cf('GET', `/accounts/${ACCOUNT}/workers/subdomain`);
  const base = `https://immigration.${sub.subdomain}.workers.dev`;
  try {
    const headers = {
      Authorization: `Bearer ${token}`,
      'User-Agent': 'himmih-soak/1.0',
      'Cache-Control': 'no-store',
    };
    if (secret) headers['x-himmih-soak'] = mintSoakHeader(secret);
    const results = await Promise.all(Array.from({ length: parallel }, async () => {
      const r = await fetch(`${base}/api/home/page`, { headers });
      const t = await r.text();
      return { status: r.status, snip: t.slice(0, 80) };
    }));
    const counts = {};
    for (const row of results) counts[row.status] = (counts[row.status] || 0) + 1;
    console.log(JSON.stringify({ parallel, hasSoakHmac: Boolean(secret), counts, sample: results.find((r) => r.status >= 400) || results[0] }, null, 2));
  } finally {
    await cf('POST', `/accounts/${ACCOUNT}/workers/scripts/immigration/subdomain`, { enabled: false, previews_enabled: false });
  }
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
