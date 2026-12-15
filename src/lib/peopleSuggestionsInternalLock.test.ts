import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '../..');

describe('people suggestions never show platform-internal fixtures', () => {
  it('SQL excludes @himmih.internal / creator-explorer-verify from rec_surface_people', () => {
    const sql = readFileSync(
      join(ROOT, 'supabase/migrations/20261215140000_people_suggestions_exclude_internal.sql'),
      'utf8',
    );
    expect(sql).toContain('rec_profile_is_platform_internal');
    expect(sql).toContain('@himmih.internal');
    expect(sql).toContain('creator-explorer-verify');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.rec_surface_people');
    expect(sql).toContain('NOT public.rec_profile_is_platform_internal');
  });

  it('client normalize drops the same labels', () => {
    const src = readFileSync(join(ROOT, 'src/lib/peopleSuggestions.ts'), 'utf8');
    expect(src).toContain('isPlatformInternalSuggestionLabel');
    expect(src).toContain('@himmih.internal');
    expect(src).toContain('creator-explorer-verify');
    expect(src).toContain('isEmailLikeUsername');
  });
});
