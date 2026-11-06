#!/usr/bin/env node
/**
 * The native app's bundle carries HIMMIH only (AGENTS.md, "The app sells nothing"): no HIMMIH Ads
 * Manager and no HIMMIH Business — their plans, deposits and checkouts live on their own web hosts.
 * Run after `vite build --config vite.app.config.ts` (npm run build:app); also used by its test.
 *
 *   node scripts/app-bundle-check.mjs dist-app
 *
 * HIMMIH itself only ever starts the sign-in handoff to those products (/api/ads/sso/start,
 * /api/biz/sso/start); their own API gateways appear in their apps alone, so finding one here means
 * the app shipped one of them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Addresses only Ads Manager and Business call. */
export const FOREIGN_MARKERS = ['/api/biz/rpc/', '/api/biz/billing/', '/api/biz/session', '/api/ads/rpc/', '/api/ads/session', '/api/ads/deposit'];

function scriptFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return scriptFiles(full);
    return /\.(m?js|html)$/.test(entry.name) ? [full] : [];
  });
}

/** Every [file, marker] the bundle in `dir` should not contain. */
export function foreignProductCode(dir) {
  const found = [];
  for (const file of scriptFiles(dir)) {
    const text = fs.readFileSync(file, 'utf8');
    // The bundle's own path (assets/x.js), the same on Windows and on CI.
    for (const marker of FOREIGN_MARKERS) if (text.includes(marker)) found.push([path.relative(dir, file).split(path.sep).join('/'), marker]);
  }
  return found;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(process.argv[2] || 'dist-app');
  if (!fs.existsSync(dir)) {
    console.error(`app-bundle-check: ${dir} does not exist; build the app first`);
    process.exit(2);
  }
  const found = foreignProductCode(dir);
  if (found.length > 0) {
    for (const [file, marker] of found) console.error(`app-bundle-check: ${file} contains ${marker}`);
    console.error('app-bundle-check: the native app must carry HIMMIH only, never Ads Manager or HIMMIH Business');
    process.exit(1);
  }
  console.log(`app-bundle-check: ${path.basename(dir)} carries HIMMIH only (no Ads Manager, no HIMMIH Business)`);
}
