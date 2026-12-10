import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATIONS = join(process.cwd(), 'supabase/migrations');

function tipMatching(substr: string): string {
  const files = readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith('.sql') && name.includes(substr))
    .sort();
  expect(files.length).toBeGreaterThan(0);
  return files[files.length - 1]!;
}

/**
 * Linked Conexões mirrors must survive messy journey rows at scale.
 * journey_documents.ai_feedback is jsonb — never btrim(jsonb).
 * get_case must fail-open mirrors so the case page never blanks.
 */
describe('relocation mirror harden — jsonb text + fail-open', () => {
  it('tip shared_dashboard migration never btrims jsonb ai_feedback raw', () => {
    const tip = tipMatching('shared_dashboard');
    const sql = readFileSync(join(MIGRATIONS, tip), 'utf8');
    expect(sql).not.toMatch(/btrim\(\s*n\.ai_feedback\s*\)/);
    expect(
      /ai_feedback\s*#>>\s*'\{\}'/.test(sql)
      || /business_relocation_json_text\(\s*n\.ai_feedback\s*\)/.test(sql),
    ).toBe(true);
  });

  it('tip fail-open migration wraps get_case mirrors and documents', () => {
    const tip = tipMatching('relocation_mirror_fail_open');
    const sql = readFileSync(join(MIGRATIONS, tip), 'utf8');
    expect(sql).toContain('business_relocation_json_text');
    expect(sql).toMatch(/shared_dashboard failed/);
    expect(sql).toMatch(/documents failed/);
    expect(sql).toMatch(/employee_progress failed/);
    expect(sql).toMatch(/linked_plan failed/);
    // Per-user caps stay — safe with hundreds of thousands of sharers.
    expect(sql).toMatch(/limit 80/);
    expect(sql).toMatch(/limit 100/);
  });
});
