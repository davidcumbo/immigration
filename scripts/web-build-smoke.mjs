#!/usr/bin/env node
/**
 * Production web builds must bake public Vite env into the JS (owner, 2026-11-10).
 *
 * Without VITE_SUPABASE_URL the social bundle crashes on boot:
 *   authUrlPrefix(undefined) → undefined.trim() → black screen, empty #root.
 * Without VITE_TURNSTILE_SITE_KEY AuthPage ships with Turnstile stubbed out and
 * every sign-in / sign-up returns captcha_required (login/cadastro dead).
 * That shipped once from a worktree that had no .env. This gate refuses both the
 * missing env BEFORE vite build and a dist that does not contain the URL AFTER.
 *
 *   node scripts/web-build-smoke.mjs --pre          # before vite build
 *   node scripts/web-build-smoke.mjs dist           # after vite build
 *   node scripts/web-build-smoke.mjs --pre && vite build && node scripts/web-build-smoke.mjs dist
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const REQUIRED_VITE_KEYS = [
  'VITE_SUPABASE_URL',
  'VITE_SUPABASE_ANON_KEY',
  'VITE_TURNSTILE_SITE_KEY',
];

/** Parse KEY=VALUE lines from a .env file (no expansion). */
export function parseEnvFile(text) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/** Merge process.env over .env / .env.local / .env.production (first file wins for missing keys). */
export function loadViteEnv(root = ROOT, env = process.env) {
  /** @type {Record<string, string>} */
  const fromFiles = {};
  for (const name of ['.env.production.local', '.env.local', '.env.production', '.env']) {
    const full = path.join(root, name);
    if (!fs.existsSync(full)) continue;
    Object.assign(fromFiles, parseEnvFile(fs.readFileSync(full, 'utf8')));
  }
  /** @type {Record<string, string>} */
  const merged = { ...fromFiles };
  for (const key of REQUIRED_VITE_KEYS) {
    if (typeof env[key] === 'string' && env[key].trim()) merged[key] = env[key].trim();
  }
  return merged;
}

/**
 * @param {Record<string, string>} env
 * @returns {{ ok: true, url: string, host: string, anonPrefix: string, turnstileSiteKey: string } | { ok: false, reason: string }}
 */
export function judgeViteEnv(env) {
  const missing = REQUIRED_VITE_KEYS.filter((key) => !env[key] || !String(env[key]).trim());
  if (missing.length) {
    return {
      ok: false,
      reason:
        `web-build-smoke: missing ${missing.join(', ')}. `
        + 'Copy a real .env into this checkout (never commit it) or export the vars before deploy. '
        + 'A vite build without Supabase vars ships a black screen; without Turnstile, login/signup die on captcha_required.',
    };
  }
  const url = String(env.VITE_SUPABASE_URL).trim();
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return { ok: false, reason: `web-build-smoke: VITE_SUPABASE_URL is not a valid URL: ${url.slice(0, 40)}` };
  }
  if (!host.includes('supabase')) {
    return { ok: false, reason: `web-build-smoke: VITE_SUPABASE_URL host looks wrong: ${host}` };
  }
  const anon = String(env.VITE_SUPABASE_ANON_KEY).trim();
  if (anon.length < 40) {
    return { ok: false, reason: 'web-build-smoke: VITE_SUPABASE_ANON_KEY is too short to be a real anon JWT' };
  }
  const turnstileSiteKey = String(env.VITE_TURNSTILE_SITE_KEY).trim();
  if (turnstileSiteKey.length < 10 || !turnstileSiteKey.startsWith('0x')) {
    return {
      ok: false,
      reason:
        'web-build-smoke: VITE_TURNSTILE_SITE_KEY looks wrong (expected a Cloudflare Turnstile sitekey). '
        + 'Without it AuthPage never loads the check and /api/auth/* answers captcha_required.',
    };
  }
  return { ok: true, url, host, anonPrefix: anon.slice(0, 24), turnstileSiteKey };
}

function listJsFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listJsFiles(full);
    return /\.m?js$/.test(entry.name) ? [full] : [];
  });
}

/**
 * @param {string} distDir
 * @param {{ host: string, anonPrefix: string, turnstileSiteKey: string }} expected
 * @returns {{ ok: true, files: number } | { ok: false, reason: string }}
 */
export function judgeBuiltBundle(distDir, expected) {
  if (!fs.existsSync(distDir)) {
    return { ok: false, reason: `web-build-smoke: ${distDir} does not exist; run vite build first` };
  }
  const files = listJsFiles(distDir);
  if (files.length === 0) {
    return { ok: false, reason: `web-build-smoke: no JS under ${distDir}` };
  }
  let hostHits = 0;
  let anonHits = 0;
  let turnstileHits = 0;
  let hasSocialOrMain = false;
  for (const file of files) {
    const base = path.basename(file);
    if (/^(socialMain|main)-/.test(base)) hasSocialOrMain = true;
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes(expected.host)) hostHits += 1;
    if (text.includes(expected.anonPrefix)) anonHits += 1;
    if (text.includes(expected.turnstileSiteKey)) turnstileHits += 1;
  }
  if (!hasSocialOrMain) {
    return { ok: false, reason: 'web-build-smoke: dist has no socialMain-*/main-* chunk — build looks incomplete' };
  }
  if (hostHits === 0) {
    return {
      ok: false,
      reason:
        `web-build-smoke: built JS does not contain Supabase host "${expected.host}". `
        + 'VITE_SUPABASE_URL was missing or empty at vite build time — refuse deploy (black screen).',
    };
  }
  if (anonHits === 0) {
    return {
      ok: false,
      reason:
        'web-build-smoke: built JS does not contain VITE_SUPABASE_ANON_KEY. '
        + 'Refuse deploy — the client cannot talk to Auth/PostgREST.',
    };
  }
  if (turnstileHits === 0) {
    return {
      ok: false,
      reason:
        'web-build-smoke: built JS does not contain VITE_TURNSTILE_SITE_KEY. '
        + 'Refuse deploy — AuthPage would stub Turnstile and login/signup would fail with captcha_required.',
    };
  }
  return { ok: true, files: files.length };
}

const IS_ENTRY = Boolean(process.argv[1])
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (IS_ENTRY) {
  const args = process.argv.slice(2);
  const pre = args.includes('--pre');
  const distArg = args.find((a) => a !== '--pre') || 'dist';
  const env = loadViteEnv(ROOT);
  const judgedEnv = judgeViteEnv(env);
  if (!judgedEnv.ok) {
    console.error(judgedEnv.reason);
    process.exit(1);
  }
  if (pre) {
    console.log(`web-build-smoke: pre-ok (host ${judgedEnv.host})`);
    process.exit(0);
  }
  const judgedDist = judgeBuiltBundle(path.resolve(ROOT, distArg), judgedEnv);
  if (!judgedDist.ok) {
    console.error(judgedDist.reason);
    process.exit(1);
  }
  console.log(
    `web-build-smoke: dist-ok (${judgedDist.files} JS files contain Supabase host + anon key + Turnstile sitekey)`,
  );
}
