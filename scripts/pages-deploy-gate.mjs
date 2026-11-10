#!/usr/bin/env node
/**
 * Production Pages deploys must come from one place: a clean tip of origin/main.
 *
 * Why (the owner, 2026-11-10): ad-hoc `wrangler pages deploy --branch=main` from a dirty
 * worktree or a release branch steals immitrip.com's aliases and puts an older/other commit
 * live — the previous production build drops even though its own deploy succeeded.
 * Preview branches (`--branch=feat/…`) are left alone; only `main` is gated.
 *
 * Runs first in `npm run pages:deploy`. Break-glass: PAGES_DEPLOY_ALLOW_DIRTY=1 (never for
 * normal agent work).
 */

import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ALLOW_DIRTY = process.env.PAGES_DEPLOY_ALLOW_DIRTY === '1';

/** @param {string[]} argv */
export function productionBranchFromArgv(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--branch=')) return arg.slice('--branch='.length);
    if (arg === '--branch' && argv[i + 1]) return argv[i + 1];
  }
  return null;
}

/** @param {(cmd: string, args: string[]) => string} run */
export function readGit(run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim()) {
  return {
    head: run('git', ['rev-parse', 'HEAD']),
    branch: run('git', ['rev-parse', '--abbrev-ref', 'HEAD']),
    dirty: run('git', ['status', '--porcelain']) !== '',
  };
}

/** Refresh and read origin/main; null if unavailable. */
export function resolveOriginMain() {
  try {
    execFileSync('git', ['fetch', 'origin', 'main'], { stdio: 'ignore' });
  } catch {
    /* offline: still compare to the last known origin/main */
  }
  try {
    return execFileSync('git', ['rev-parse', 'origin/main'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

/**
 * @param {{
 *   argv?: string[],
 *   git?: { head: string, branch: string, dirty: boolean },
 *   originMain?: string | null,
 *   allowDirty?: boolean,
 * }} [opts]
 * @returns {{ ok: true, effectiveBranch: string } | { ok: false, reason: string }}
 */
export function judgePagesDeploy(opts = {}) {
  const argv = opts.argv ?? process.argv.slice(2);
  const git = opts.git ?? readGit();
  const allowDirty = opts.allowDirty ?? ALLOW_DIRTY;
  const branchArg = productionBranchFromArgv(argv);
  const effectiveBranch = branchArg ?? git.branch;

  if (effectiveBranch !== 'main') {
    return { ok: true, effectiveBranch };
  }

  if (git.dirty && !allowDirty) {
    return {
      ok: false,
      reason:
        'pages:deploy to main refused: working tree is dirty. Merge to main and deploy a clean tip — '
        + 'a dirty --branch=main steals immitrip.com from the shared production commit. '
        + '(Break-glass: PAGES_DEPLOY_ALLOW_DIRTY=1.)',
    };
  }

  const originMain = opts.originMain !== undefined ? opts.originMain : resolveOriginMain();

  if (!originMain) {
    return {
      ok: false,
      reason: 'pages:deploy to main refused: could not resolve origin/main. Fetch and try again.',
    };
  }

  if (git.head !== originMain) {
    return {
      ok: false,
      reason:
        `pages:deploy to main refused: HEAD ${git.head.slice(0, 8)} is not origin/main ${originMain.slice(0, 8)}. `
        + 'Merge your work into main first so every agent publishes the same tip — '
        + 'otherwise another deploy puts a different commit live and the site drops the last release.',
    };
  }

  return { ok: true, effectiveBranch: 'main' };
}

const IS_ENTRY_POINT = Boolean(process.argv[1])
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (IS_ENTRY_POINT) {
  const result = judgePagesDeploy();
  if (!result.ok) {
    console.error(result.reason);
    process.exit(1);
  }
  console.log(`pages-deploy-gate: ok (branch ${result.effectiveBranch}, tip of origin/main)`);
}
