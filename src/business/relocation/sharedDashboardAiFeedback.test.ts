import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * journey_documents.ai_feedback is jsonb. shared_dashboard must extract text
 * (via #>> '{}') before btrim — btrim(jsonb) raises 42883 and blanks the
 * Conexões case page with error.generic when anyone opens a linked share.
 */
describe('business_relocation_shared_dashboard — ai_feedback text extract', () => {
  it('tip migration casts jsonb ai_feedback before btrim', () => {
    const dir = join(process.cwd(), 'supabase/migrations');
    const files = readdirSync(dir)
      .filter((name) => name.endsWith('.sql') && name.includes('shared_dashboard'))
      .sort();
    expect(files.length).toBeGreaterThan(0);
    const tip = files[files.length - 1]!;
    const sql = readFileSync(join(dir, tip), 'utf8');
    expect(sql).toMatch(/ai_feedback\s*#>>\s*'\{\}'/);
    expect(sql).not.toMatch(/btrim\(\s*n\.ai_feedback\s*\)/);
  });
});
