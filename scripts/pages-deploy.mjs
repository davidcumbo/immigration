#!/usr/bin/env node
/**
 * Production Pages deploy entry: gate first (same tip of origin/main), then the usual
 * security → env smoke → build → dist smoke → wrangler chain. npm forwards `--branch=main`
 * here; putting the gate as a separate `&&` step left those flags only on wrangler, so a
 * dirty non-main worktree could still publish as main (owner, 2026-11-10).
 *
 * web-build-smoke (owner, 2026-11-10 / 2026-12-14): refuses a missing
 * VITE_SUPABASE_* or VITE_TURNSTILE_SITE_KEY .env and a dist that does not embed
 * them — missing Supabase shipped a black empty #root; missing Turnstile shipped
 * login/signup stuck on captcha_required.
 */

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { judgePagesDeploy } from './pages-deploy-gate.mjs';

const args = process.argv.slice(2);
const judged = judgePagesDeploy({ argv: args });
if (!judged.ok) {
  console.error(judged.reason);
  process.exit(1);
}
console.log(`pages-deploy-gate: ok (branch ${judged.effectiveBranch}, tip of origin/main)`);

const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string} cmd @param {string[]} cmdArgs */
function run(cmd, cmdArgs) {
  const result = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(npm, ['run', 'security:check']);
run('node', ['scripts/web-build-smoke.mjs', '--pre']);
run(npx, ['vite', 'build']);
run('node', ['scripts/web-build-smoke.mjs', 'dist']);
run('node', ['scripts/verify-turnstile-published.mjs']);
run(npm, ['run', 'build:seo']);
run(npm, ['run', 'build:sw']);
run(npm, ['run', 'mobile:well-known']);
run('node', ['scripts/third-party-notices.mjs', 'dist']);
run('node', ['scripts/console-isolation.mjs', 'dist']);
run(npx, ['wrangler', 'pages', 'deploy', ...args]);
run('node', ['scripts/verify-turnstile-published.mjs']);
