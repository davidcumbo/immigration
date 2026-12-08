import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const MIGRATION = readFileSync(
  join(ROOT, 'supabase/migrations/20261208130000_country_decisive_emigrants_groups.sql'),
  'utf8',
);
const SQL_TEST = readFileSync(
  join(ROOT, 'supabase/tests/country_decisive_emigrants_groups.sql'),
  'utf8',
);

describe('country decisive emigrants community groups (migration 20261208130000)', () => {
  it('defines idempotent ensure RPCs scoped to path_country_codes (service_role only)', () => {
    expect(MIGRATION).toContain('country_decisive_emigrants_ensure_group(p_iso2 text)');
    expect(MIGRATION).toContain('country_decisive_emigrants_ensure_all()');
    expect(MIGRATION).toContain("v_name := 'Emigrantes Décisivos ' || v_country_name");
    expect(MIGRATION).toContain("from public.path_country_codes pc");
    expect(MIGRATION).toContain('community_groups_emigrantes_decisivos_host_uidx');
    expect(MIGRATION).toContain("category = 'emigrantes_decisivos' and system_key is null");
    expect(MIGRATION).toContain('grant execute on function public.country_decisive_emigrants_ensure_group(text) to service_role');
    expect(MIGRATION).not.toMatch(/grant execute on function public\.country_decisive_emigrants_ensure_group\(text\) to authenticated/i);
  });

  it('keeps groups visible in Comunidade (no system_key) with host_country_code ISO2', () => {
    expect(MIGRATION).toContain('host_country_code');
    expect(MIGRATION).not.toContain("system_key = 'emigrantes");
    expect(MIGRATION).toMatch(/insert into public\.community_groups[\s\S]*host_country_code/);
  });

  it('indexes search by host country and skips event_chat shells', () => {
    expect(MIGRATION).toContain('g.system_key IS NULL');
    expect(MIGRATION).toContain('coalesce(lower(g.host_country_code), g.country_code)');
    expect(MIGRATION).toContain('host_country_code, banner_url, created_by, system_key');
  });

  it('ships a rolled-back SQL rehearsal for idempotency', () => {
    expect(SQL_TEST).toContain('country_decisive_emigrants_ensure_group');
    expect(SQL_TEST).toContain('idempotent');
    expect(SQL_TEST).toContain('raise notice');
  });
});