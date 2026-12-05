import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts/cloud-agent-secrets.mjs');

function run(args, env) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  });
}

describe('cloud-agent-secrets', () => {
  it('--require-sql exits 2 when the token is absent', () => {
    const r = run(['--require-sql'], { SUPABASE_ACCESS_TOKEN: '' });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/SUPABASE_ACCESS_TOKEN missing/);
    expect(r.stderr + r.stdout).not.toMatch(/sbp_/);
    expect(r.stderr).toMatch(/new_cloud_vm/);
  });

  it('--check reports OK for sql when the token is set without printing it', () => {
    const token = 'sbp_test_token_not_real_0000';
    const r = run(['--check'], { SUPABASE_ACCESS_TOKEN: token });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/OK\tsql\tSUPABASE_ACCESS_TOKEN/);
    expect(r.stdout + r.stderr).not.toContain(token);
  });
});
