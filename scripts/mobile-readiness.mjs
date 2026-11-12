#!/usr/bin/env node
/**
 * What still blocks a store submission for the native app (docs/mobile-app.md).
 *
 *   node scripts/mobile-readiness.mjs
 *
 * Exit 0 only when every check that can be verified without Apple/Play secrets is green AND
 * the owner env that ships association files + FCM is present. Missing owner credentials are
 * reported as blockers, not skipped.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ok = (msg) => console.log(`ok  ${msg}`);
const bad = (msg) => console.log(`FAIL ${msg}`);

const blockers = [];
const notes = [];

function needFile(rel, why) {
  const full = path.join(root, rel);
  if (fs.existsSync(full)) ok(rel);
  else {
    bad(`${rel} — ${why}`);
    blockers.push(rel);
  }
}

function needEnv(name, why) {
  const value = (process.env[name] ?? '').trim();
  if (value) ok(`${name} set`);
  else {
    bad(`${name} unset — ${why}`);
    blockers.push(name);
  }
}

needFile('capacitor.config.ts', 'Capacitor config');
needFile('docs/mobile-app.md', 'runbook');
needFile('src/native/index.ts', 'native bridge boot');
needFile('android/app/build.gradle', 'Android project');
needFile('ios/App/App/Info.plist', 'iOS project');
needFile('worker/appCors.ts', 'Worker CORS for app origins');
needFile('.github/workflows/mobile.yml', 'CI mobile builds');

needFile('android/app/google-services.json', 'Firebase Android (gitignored; owner places file)');
needFile('ios/App/App/GoogleService-Info.plist', 'Firebase iOS (gitignored; owner places file)');
needFile('android/keystore.properties', 'Play upload keystore pointer (gitignored)');

needEnv('APPLE_TEAM_ID', 'writes dist/.well-known/apple-app-site-association on site deploy');
needEnv('ANDROID_CERT_SHA256', 'writes dist/.well-known/assetlinks.json on site deploy');
needEnv('VITE_GOOGLE_WEB_CLIENT_ID', 'native Google sign-in (web client id)');
needEnv('VITE_GOOGLE_IOS_CLIENT_ID', 'native Google sign-in on iOS');

const wrangler = fs.readFileSync(path.join(root, 'wrangler.worker.jsonc'), 'utf8');
if (/APP_MIN_VERSION"\s*:\s*"1\.0\.0"/.test(wrangler)) ok('APP_MIN_VERSION=1.0.0 in wrangler');
else notes.push('APP_MIN_VERSION unexpected in wrangler.worker.jsonc');

if (/APP_STORE_URL_IOS"\s*:\s*""/.test(wrangler) || /APP_STORE_URL_ANDROID"\s*:\s*""/.test(wrangler)) {
  notes.push('APP_STORE_URL_IOS / APP_STORE_URL_ANDROID still empty — fill after store listings exist');
}

console.log('');
if (notes.length) {
  console.log('notes:');
  for (const n of notes) console.log(`  - ${n}`);
  console.log('');
}

if (blockers.length) {
  console.log(`${blockers.length} blocker(s) remain before store submission.`);
  process.exit(1);
}

console.log('All readiness checks passed.');
process.exit(0);
