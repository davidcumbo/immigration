import { describe, expect, it } from 'vitest';
import { judgePagesDeploy, productionBranchFromArgv } from './pages-deploy-gate.mjs';

const TIP = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

describe('productionBranchFromArgv', () => {
  it('reads --branch= and --branch value', () => {
    expect(productionBranchFromArgv(['--project-name=immi7', '--branch=main'])).toBe('main');
    expect(productionBranchFromArgv(['--branch', 'feat/x'])).toBe('feat/x');
    expect(productionBranchFromArgv(['--project-name=immi7'])).toBe(null);
  });
});

describe('judgePagesDeploy', () => {
  it('allows preview branches even when dirty or off main', () => {
    const result = judgePagesDeploy({
      argv: ['--branch=release/security-audit'],
      git: { head: OTHER, branch: 'release/security-audit', dirty: true },
      originMain: TIP,
    });
    expect(result).toEqual({ ok: true, effectiveBranch: 'release/security-audit' });
  });

  it('refuses a dirty tree publishing as main', () => {
    const result = judgePagesDeploy({
      argv: ['--branch=main'],
      git: { head: TIP, branch: 'main', dirty: true },
      originMain: TIP,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/dirty/i);
  });

  it('refuses HEAD that is not origin/main even when clean', () => {
    const result = judgePagesDeploy({
      argv: ['--branch=main'],
      git: { head: OTHER, branch: 'feat/stories', dirty: false },
      originMain: TIP,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/not origin\/main/);
  });

  it('allows a clean tip of origin/main', () => {
    const result = judgePagesDeploy({
      argv: ['--project-name=immi7', '--branch=main'],
      git: { head: TIP, branch: 'main', dirty: false },
      originMain: TIP,
    });
    expect(result).toEqual({ ok: true, effectiveBranch: 'main' });
  });

  it('honours --branch=main even when the local branch name is not main', () => {
    // npm used to append flags only to wrangler; the gate must see them itself.
    const result = judgePagesDeploy({
      argv: ['--project-name=immi7', '--branch=main'],
      git: { head: OTHER, branch: 'deploy/pages-gate', dirty: false },
      originMain: TIP,
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/not origin\/main/);
  });

  it('treats current branch main with no --branch as production', () => {
    const result = judgePagesDeploy({
      argv: ['--project-name=immi7'],
      git: { head: OTHER, branch: 'main', dirty: false },
      originMain: TIP,
    });
    expect(result.ok).toBe(false);
  });

  it('break-glass allows dirty only when opted in', () => {
    const blocked = judgePagesDeploy({
      argv: ['--branch=main'],
      git: { head: TIP, branch: 'main', dirty: true },
      originMain: TIP,
      allowDirty: false,
    });
    expect(blocked.ok).toBe(false);
    const allowed = judgePagesDeploy({
      argv: ['--branch=main'],
      git: { head: TIP, branch: 'main', dirty: true },
      originMain: TIP,
      allowDirty: true,
    });
    expect(allowed).toEqual({ ok: true, effectiveBranch: 'main' });
  });
});
