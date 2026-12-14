#!/usr/bin/env node
/**
 * Post-publish proof: the Turnstile sitekey is in .env and baked into dist
 * (and optionally into the live AuthPage chunk). Agents must run this after
 * pages:deploy / cf:deploy / Worker asset deploys — see
 * .cursor/rules/turnstile-deploy-verify.mdc.
 *
 *   node scripts/verify-turnstile-published.mjs
 *   node scripts/verify-turnstile-published.mjs --live
 *   node scripts/verify-turnstile-published.mjs dist --live
 *
 * Never prints the full sitekey.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadViteEnv, judgeViteEnv, judgeBuiltBundle } from './web-build-smoke.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function mask(sitekey) {
  if (!sitekey) return '(missing)';
  return `len=${sitekey.length} prefix=${sitekey.slice(0, 4)}…`;
}

function listAuthPageChunks(distDir) {
  const assets = path.join(distDir, 'assets');
  if (!fs.existsSync(assets)) return [];
  return fs.readdirSync(assets)
    .filter((name) => /^AuthPage-.*\.js$/.test(name))
    .map((name) => path.join(assets, name));
}

/**
 * @param {string} distDir
 * @param {string} sitekey
 */
export function judgeDistTurnstile(distDir, sitekey) {
  const judged = judgeBuiltBundle(distDir, {
    host: 'placeholder.supabase.co',
    anonPrefix: 'eyJhbGciOiJIUzI1NiIs',
    turnstileSiteKey: sitekey,
  });
  // judgeBuiltBundle also requires supabase host/anon; for post-check we only need turnstile hits.
  // Prefer a direct AuthPage scan when the full smoke shape is awkward for partial dist fixtures.
  const authChunks = listAuthPageChunks(distDir);
  if (authChunks.length === 0) {
    return { ok: false, reason: 'verify-turnstile: no AuthPage-*.js under dist/assets' };
  }
  let hits = 0;
  for (const file of authChunks) {
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes(sitekey)) hits += 1;
  }
  if (hits === 0) {
    return {
      ok: false,
      reason:
        'verify-turnstile: AuthPage chunk does not contain VITE_TURNSTILE_SITE_KEY — '
        + 'this dist would ship captcha_required on login/signup',
    };
  }
  return { ok: true, authChunks: authChunks.map((f) => path.basename(f)), hits };
}

/**
 * @param {string} sitekey
 * @param {{ fetchImpl?: typeof fetch, origin?: string }} [opts]
 */
export async function judgeLiveTurnstile(sitekey, opts = {}) {
  const origin = opts.origin || 'https://immitrip.com';
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return { ok: false, reason: 'verify-turnstile: fetch unavailable for --live' };
  }
  try {
    const htmlRes = await fetchImpl(`${origin}/auth`, {
      headers: { 'Cache-Control': 'no-cache' },
      redirect: 'follow',
    });
    if (!htmlRes.ok) {
      return { ok: false, reason: `verify-turnstile: live /auth HTTP ${htmlRes.status}` };
    }
    const html = await htmlRes.text();
    const match = html.match(/assets\/AuthPage-[A-Za-z0-9_-]+\.js/);
    if (!match) {
      // SPA shell may not inline the chunk name; try known dist name via assets listing is not available.
      // Fall back: scan any script tags mentioning AuthPage in modulepreload/import.
      const preload = html.match(/AuthPage-[A-Za-z0-9_-]+\.js/);
      if (!preload) {
        return {
          ok: false,
          reason:
            'verify-turnstile: live /auth HTML has no AuthPage chunk reference '
            + '(Cloudflare challenge or unexpected shell) — re-check headed or via pages.dev',
        };
      }
    }
    const assetPath = (match || html.match(/assets\/AuthPage-[A-Za-z0-9_-]+\.js/))[0];
    const jsRes = await fetchImpl(`${origin}/${assetPath}`, { headers: { 'Cache-Control': 'no-cache' } });
    if (!jsRes.ok) {
      return { ok: false, reason: `verify-turnstile: live ${assetPath} HTTP ${jsRes.status}` };
    }
    const js = await jsRes.text();
    if (!js.includes(sitekey)) {
      return {
        ok: false,
        reason:
          `verify-turnstile: live ${assetPath} missing Turnstile sitekey — `
          + 'republish with VITE_TURNSTILE_SITE_KEY baked in',
      };
    }
    if (!js.includes('challenges.cloudflare.com') && !js.includes('turnstile')) {
      return { ok: false, reason: `verify-turnstile: live ${assetPath} has sitekey but no Turnstile client wiring` };
    }
    return { ok: true, assetPath };
  } catch (err) {
    return {
      ok: false,
      reason: `verify-turnstile: live check failed (${err instanceof Error ? err.message : 'error'})`,
    };
  }
}

const IS_ENTRY = Boolean(process.argv[1])
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (IS_ENTRY) {
  const args = process.argv.slice(2);
  const live = args.includes('--live');
  const distArg = args.find((a) => a !== '--live') || 'dist';
  const distDir = path.resolve(ROOT, distArg);

  const env = loadViteEnv(ROOT);
  const judgedEnv = judgeViteEnv(env);
  if (!judgedEnv.ok) {
    console.error(judgedEnv.reason);
    process.exit(1);
  }
  console.log(`verify-turnstile: env sitekey ${mask(judgedEnv.turnstileSiteKey)}`);

  const distJudged = judgeDistTurnstile(distDir, judgedEnv.turnstileSiteKey);
  if (!distJudged.ok) {
    console.error(distJudged.reason);
    process.exit(1);
  }
  console.log(
    `verify-turnstile: dist-ok (${distJudged.authChunks.join(', ')}, ${distJudged.hits} chunk(s) contain sitekey)`,
  );

  // Full smoke shape (supabase + turnstile) when dist looks complete.
  const full = judgeBuiltBundle(distDir, judgedEnv);
  if (!full.ok) {
    console.error(full.reason);
    process.exit(1);
  }
  console.log('verify-turnstile: dist also passes web-build-smoke turnstile+supabase checks');

  if (live) {
    const liveJudged = await judgeLiveTurnstile(judgedEnv.turnstileSiteKey);
    if (!liveJudged.ok) {
      console.error(liveJudged.reason);
      process.exit(1);
    }
    console.log(`verify-turnstile: live-ok (${liveJudged.assetPath})`);
  }

  console.log('verify-turnstile: PASS — publish includes Turnstile sitekey');
}
