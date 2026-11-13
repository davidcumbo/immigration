#!/usr/bin/env node
/**
 * Put the Firebase Admin JSON into the Worker as FCM_SERVICE_ACCOUNT.
 *
 *   npm run mobile:put-fcm
 *
 * Looks for secrets/mobile/fcm-service-account.json first, then any
 * *firebase-adminsdk*.json in secrets/mobile/ or the user's Downloads.
 * Never prints the key material.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const drop = path.join(root, 'secrets', 'mobile');
const downloads = path.join(os.homedir(), 'Downloads');

function candidates() {
  const out = [];
  const preferred = path.join(drop, 'fcm-service-account.json');
  if (fs.existsSync(preferred)) out.push(preferred);
  for (const dir of [drop, downloads]) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!/firebase-adminsdk.*\.json$/i.test(name) && name !== 'fcm-service-account.json') continue;
      const full = path.join(dir, name);
      if (!out.includes(full) && fs.existsSync(full)) out.push(full);
    }
  }
  return out;
}

function validate(file) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`${path.basename(file)} is not valid JSON`);
  }
  if (!parsed.private_key || !parsed.client_email || !parsed.project_id) {
    throw new Error(`${path.basename(file)} is not a Firebase/Google service-account key`);
  }
  if (parsed.project_id !== 'himmih-trip') {
    throw new Error(`expected project_id himmih-trip, got ${parsed.project_id}`);
  }
  return parsed;
}

const found = candidates();
if (!found.length) {
  console.error('No FCM service-account JSON found.');
  console.error('Firebase › himmih-trip › Project settings › Service accounts › Generate new private key');
  console.error(`Save as ${path.relative(root, path.join(drop, 'fcm-service-account.json'))}`);
  process.exit(1);
}

const src = found[0];
const account = validate(src);
const dest = path.join(drop, 'fcm-service-account.json');
if (path.resolve(src) !== path.resolve(dest)) {
  fs.mkdirSync(drop, { recursive: true });
  fs.copyFileSync(src, dest);
  console.log(`ok  copied → secrets/mobile/fcm-service-account.json (${account.client_email})`);
} else {
  console.log(`ok  secrets/mobile/fcm-service-account.json (${account.client_email})`);
}

const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const result = spawnSync(
  npx,
  ['wrangler', 'secret', 'put', 'FCM_SERVICE_ACCOUNT', '--config', 'wrangler.worker.jsonc'],
  { cwd: root, input: fs.readFileSync(dest), stdio: ['pipe', 'inherit', 'inherit'], shell: process.platform === 'win32' },
);
if (result.status !== 0) process.exit(result.status ?? 1);
console.log('ok  FCM_SERVICE_ACCOUNT set on the Worker');
