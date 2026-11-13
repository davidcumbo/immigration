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
const drop = path.join(root, 'secrets', 'mobile');
const ok = (msg) => console.log(`ok  ${msg}`);
const bad = (msg) => console.log(`FAIL ${msg}`);

const blockers = [];
const notes = [];

/** Load gitignored .env so readiness sees APPLE_TEAM_ID etc. without exporting them. */
function loadEnvFile() {
  const envPath = path.join(root, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    if (process.env[m[1]]) continue;
    process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnvFile();

function needFile(rel, why) {
  const full = path.join(root, rel);
  if (fs.existsSync(full)) ok(rel);
  else {
    const dropHint = path.join(drop, path.basename(rel));
    const hint = fs.existsSync(dropHint) ? ' (in secrets/mobile — run npm run mobile:apply-secrets)' : '';
    bad(`${rel} — ${why}${hint}`);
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

function needDropOrTarget(dropName, targetRel, why) {
  const target = path.join(root, targetRel);
  const inDrop = path.join(drop, dropName);
  if (fs.existsSync(target)) {
    ok(targetRel);
    return;
  }
  if (fs.existsSync(inDrop)) {
    bad(`${targetRel} — ${why} (found secrets/mobile/${dropName}; run npm run mobile:apply-secrets)`);
    blockers.push(targetRel);
    return;
  }
  bad(`${targetRel} — ${why} (drop as secrets/mobile/${dropName})`);
  blockers.push(targetRel);
}

needFile('capacitor.config.ts', 'Capacitor config');
needFile('docs/mobile-app.md', 'runbook');
needFile('src/native/index.ts', 'native bridge boot');
needFile('android/app/build.gradle', 'Android project');
needFile('ios/App/App/Info.plist', 'iOS project');
needFile('worker/appCors.ts', 'Worker CORS for app origins');
needFile('.github/workflows/mobile.yml', 'CI mobile builds');

needDropOrTarget('google-services.json', 'android/app/google-services.json', 'Firebase Android');
needDropOrTarget('GoogleService-Info.plist', 'ios/App/App/GoogleService-Info.plist', 'Firebase iOS');
needDropOrTarget('keystore.properties', 'android/keystore.properties', 'Play upload keystore pointer');

const fcmDrop = path.join(drop, 'fcm-service-account.json');
if (fs.existsSync(fcmDrop)) notes.push('fcm-service-account.json present — npm run mobile:put-fcm when the Worker secret needs refresh');
else notes.push('optional: secrets/mobile/fcm-service-account.json then npm run mobile:put-fcm');

// assembleDebug / emulator use ~/.android/debug.keystore — not the Play upload SHA.
notes.push('emulator Google Sign-In: register debug SHA-1 EE:32:9B:F2:E1:F8:8D:37:91:9C:8F:D6:87:53:8E:94:BE:10:34:88 on Firebase Android (docs/mobile-app.md §4.4)');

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
