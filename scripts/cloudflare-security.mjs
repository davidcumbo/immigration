#!/usr/bin/env node
/**
 * Cloudflare zone security control for immitrip.com — incident-response lever (audit item #1).
 *
 * WHY THIS IS A SCRIPT AND NOT AN "ALWAYS ON" SETTING:
 * "Under Attack" mode shows every visitor a ~5-second JS interstitial. Left on permanently it
 * would (a) block Googlebot and the other crawlers the public-SEO routes depend on, and (b) add
 * five seconds to every first page load. That is a self-inflicted outage of UX and SEO, so it is
 * deliberately NOT enabled in steady state. This puts the lever one command away for a real
 * attack instead.
 *
 * Steady state stays `medium` (Cloudflare default — no friction for normal users). During an
 * actual L7 flood, run `under-attack`; when it passes, run `normal`. `high` is a middle option
 * that challenges only poor-reputation IPs (a quick checkbox, not the full interstitial).
 *
 * Usage:
 *   CF_API_TOKEN=... CF_ZONE_ID=6fd0ca01f3a79bbc3f4331576fbdfaae \
 *     node scripts/cloudflare-security.mjs <status|normal|high|under-attack>
 *
 * The token needs only "Zone > Zone Settings > Edit" for this zone. It is read from the
 * environment and never stored in the repo. You can keep it in the gitignored .env as
 * CF_API_TOKEN / CF_ZONE_ID and this script will pick it up.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Pull CF_API_TOKEN / CF_ZONE_ID from the gitignored .env if not already in the environment.
function loadEnv() {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const envPath = path.join(dir, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();

const TOKEN = process.env.CF_API_TOKEN;
const ZONE = process.env.CF_ZONE_ID || '6fd0ca01f3a79bbc3f4331576fbdfaae';
const cmd = (process.argv[2] || 'status').toLowerCase();

const LEVELS = {
  normal: 'medium',        // Cloudflare default — no friction; steady state
  high: 'high',            // challenge only poor-reputation IPs
  'under-attack': 'under_attack', // EMERGENCY: JS interstitial for everyone (breaks SEO/API while on)
};

if (!TOKEN) {
  console.error('Missing CF_API_TOKEN (env or .env). Needs Zone > Zone Settings > Edit.');
  process.exit(1);
}

async function cf(method, pathname, body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${ZONE}${pathname}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!json.success) {
    console.error('Cloudflare API error:', JSON.stringify(json.errors));
    process.exit(1);
  }
  return json.result;
}

if (cmd === 'status') {
  const r = await cf('GET', '/settings/security_level');
  const label = Object.entries(LEVELS).find(([, v]) => v === r.value)?.[0] ?? r.value;
  console.log(`security_level = ${r.value} (${label})`);
  if (r.value === 'under_attack') console.log('  ⚠  UNDER ATTACK is ON — every visitor is challenged. Run `normal` once the attack passes.');
  process.exit(0);
}

if (!(cmd in LEVELS)) {
  console.error(`Unknown command "${cmd}". Use: status | normal | high | under-attack`);
  process.exit(1);
}

if (cmd === 'under-attack') {
  console.log('⚠  Enabling UNDER ATTACK mode: every visitor gets a ~5s challenge, crawlers are');
  console.log('   blocked, and API/mobile clients may break. Use only during an active attack.');
  console.log('   Run `node scripts/cloudflare-security.mjs normal` to turn it back off.');
}

const updated = await cf('PATCH', '/settings/security_level', { value: LEVELS[cmd] });
console.log(`security_level -> ${updated.value}`);
