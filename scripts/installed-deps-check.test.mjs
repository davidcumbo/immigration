import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const script = path.resolve('scripts/installed-deps-check.mjs');
const dirs = [];
const project = (packages, installed) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deps-check-'));
  dirs.push(dir);
  fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': {}, ...packages } }));
  for (const [name, version] of Object.entries(installed)) {
    fs.mkdirSync(path.join(dir, 'node_modules', name), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules', name, 'package.json'), JSON.stringify({ name, version }));
  }
  return dir;
};
const run = (dir) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }) };
  } catch (error) {
    return { code: error.status, out: `${error.stdout}${error.stderr}` };
  }
};

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('installed-deps-check', () => {
  // The case that happened: a worktree linked to a checkout still holding the library version the
  // lockfile had moved away from for a security advisory.
  it('refuses a node_modules that holds another version than the lockfile', () => {
    const result = run(project({ 'node_modules/dompurify': { version: '3.4.16' } }, { dompurify: '3.4.14' }));
    expect(result.code).toBe(1);
    expect(result.out).toContain('dompurify: lockfile 3.4.16, installed 3.4.14');
  });

  it('passes a matching tree, and leaves missing and other-platform packages to the build', () => {
    const result = run(project({
      'node_modules/dompurify': { version: '3.4.16' },
      'node_modules/not-installed': { version: '1.0.0' },
      'node_modules/@cloudflare/workerd-darwin-64': { version: '1.2.3', optional: true, os: ['darwin'] },
    }, { dompurify: '3.4.16' }));
    expect(result.code).toBe(0);
    expect(result.out).toContain('1 installed packages match');
  });

  it('runs before every build and deploy, inside security:check', () => {
    const scripts = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts;
    expect(scripts['security:check']).toContain('node scripts/installed-deps-check.mjs');
    expect(scripts['pages:deploy']).toContain('node scripts/pages-deploy-gate.mjs');
    expect(scripts['pages:deploy']).toMatch(/pages-deploy-gate\.mjs && npm run security:check && /);
    expect(scripts['cf:deploy']).toMatch(/^npm run security:check && /);
    expect(scripts.prebuild).toBe('npm run security:check');
  });
});
