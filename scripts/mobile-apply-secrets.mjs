#!/usr/bin/env node
/**
 * Copy owner mobile credentials from secrets/mobile/ into the gitignored native paths.
 *
 *   node scripts/mobile-apply-secrets.mjs
 *
 * Does not put secrets in git. Missing files are listed; present ones are copied.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const drop = path.join(root, 'secrets', 'mobile');

const COPIES = [
  { from: 'google-services.json', to: 'android/app/google-services.json' },
  { from: 'GoogleService-Info.plist', to: 'ios/App/App/GoogleService-Info.plist' },
  { from: 'keystore.properties', to: 'android/keystore.properties' },
];

if (!fs.existsSync(drop)) {
  fs.mkdirSync(drop, { recursive: true });
  console.log(`created ${path.relative(root, drop)} — drop files there (see README.md)`);
}

let copied = 0;
for (const { from, to } of COPIES) {
  const src = path.join(drop, from);
  const dest = path.join(root, to);
  if (!fs.existsSync(src)) {
    console.log(`skip ${from} (not in secrets/mobile/)`);
    continue;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  console.log(`ok  ${from} → ${to}`);
  copied += 1;
}

for (const name of ['upload.jks', 'upload.keystore', 'himmih-upload.jks']) {
  const src = path.join(drop, name);
  if (!fs.existsSync(src)) continue;
  const dest = path.join(root, 'android', 'app', name);
  fs.copyFileSync(src, dest);
  console.log(`ok  ${name} → android/app/${name}`);
  copied += 1;
}

const fcm = path.join(drop, 'fcm-service-account.json');
if (fs.existsSync(fcm)) {
  console.log('ok  fcm-service-account.json present — run:');
  console.log('    npx wrangler secret put FCM_SERVICE_ACCOUNT --config wrangler.worker.jsonc < secrets/mobile/fcm-service-account.json');
} else {
  console.log('skip fcm-service-account.json (not in secrets/mobile/)');
}

console.log(copied ? `\n${copied} file(s) applied.` : '\nNothing to copy yet — drop files into secrets/mobile/');
process.exit(copied > 0 ? 0 : 1);
