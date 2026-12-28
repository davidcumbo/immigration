#!/usr/bin/env node
/**
 * The native app's association files, written into the site's build output (docs/mobile-app.md):
 *
 *   dist/.well-known/apple-app-site-association   Universal Links (iOS)
 *   dist/.well-known/assetlinks.json              App Links (Android)
 *
 *   node scripts/mobile-well-known.mjs dist
 *
 * Both name identifiers only the owner has — the Apple Team ID and the SHA-256 fingerprint of the
 * Android signing certificate — read from the environment of the machine that builds the site:
 *
 *   APPLE_TEAM_ID          "ABCDE12345"
 *   ANDROID_CERT_SHA256    "AA:BB:…" (several, comma-separated: the upload key and Play's signing key)
 *
 * Unset: nothing is written, and the build is the same as before the app existed. The files carry
 * no secret (Apple's and Google's servers read them, and so can anyone), only which signed app may
 * claim links to the site. The paths excluded here are the paths that are not screens of the app.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Same as mobile-readiness: site deploys often only have Team ID / SHA-256 in gitignored .env. */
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

/** apps/mobile/app.json: expo.android.package / expo.ios.bundleIdentifier. A test keeps the two in step. */
export const APP_ID = 'com.immitrip.himmih';

/** The site's paths that are not screens of the app. This list is the single source of truth. */
export const NOT_A_SCREEN = Object.freeze([
  '/api/', '/media/', '/private/', '/shorts-media/', '/story-media/',
  '/auth/', '/ads-sso', '/business-sso', '/sitemap.xml', '/.well-known/', '/blog/feed',
]);

const TEAM_ID = /^[A-Z0-9]{10}$/;
const FINGERPRINT = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;

function excludedComponents() {
  return NOT_A_SCREEN.map((prefix) => ({ '/': prefix.endsWith('/') ? `${prefix}*` : `${prefix}*`, exclude: true }));
}

/** Apple's file: every path of the site opens the app, except what is not a screen of it. */
export function appleAppSiteAssociation(teamId) {
  const appId = `${teamId}.${APP_ID}`;
  return {
    applinks: {
      details: [
        {
          appIDs: [appId],
          components: [...excludedComponents(), { '/': '/*' }],
        },
      ],
    },
    webcredentials: { apps: [appId] },
  };
}

/** Google's file: the signed app(s) that may open every link to the site. */
export function assetLinks(fingerprints) {
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: APP_ID, sha256_cert_fingerprints: fingerprints },
    },
  ];
}

/** Pure: what to write for this environment, or why nothing. */
export function wellKnownFiles(env) {
  const teamId = (env.APPLE_TEAM_ID ?? '').trim().toUpperCase();
  const fingerprints = (env.ANDROID_CERT_SHA256 ?? '')
    .split(',')
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean);
  const files = {};
  const skipped = [];
  if (teamId) {
    if (!TEAM_ID.test(teamId)) throw new Error('APPLE_TEAM_ID must be the 10-character Team ID');
    files['apple-app-site-association'] = appleAppSiteAssociation(teamId);
  } else {
    skipped.push('apple-app-site-association (APPLE_TEAM_ID unset)');
  }
  if (fingerprints.length) {
    for (const fingerprint of fingerprints) {
      if (!FINGERPRINT.test(fingerprint)) throw new Error(`ANDROID_CERT_SHA256: not a SHA-256 fingerprint: ${fingerprint}`);
    }
    files['assetlinks.json'] = assetLinks(fingerprints);
  } else {
    skipped.push('assetlinks.json (ANDROID_CERT_SHA256 unset)');
  }
  return { files, skipped };
}

export function writeWellKnown(outDir, env = process.env) {
  const { files, skipped } = wellKnownFiles(env);
  const names = Object.keys(files);
  if (names.length) {
    const dir = path.join(outDir, '.well-known');
    fs.mkdirSync(dir, { recursive: true });
    for (const name of names) fs.writeFileSync(path.join(dir, name), `${JSON.stringify(files[name], null, 2)}\n`);
  }
  return { written: names, skipped };
}

const IS_ENTRY_POINT = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (IS_ENTRY_POINT) {
  const outDir = process.argv[2];
  if (!outDir || !fs.existsSync(outDir)) {
    console.error('usage: node scripts/mobile-well-known.mjs <dist>   (the build output must exist)');
    process.exit(2);
  }
  const { written, skipped } = writeWellKnown(path.resolve(outDir));
  for (const name of written) console.log(`mobile-well-known: wrote .well-known/${name}`);
  for (const reason of skipped) console.log(`mobile-well-known: skipped ${reason}`);
}
