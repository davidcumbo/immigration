import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SEARCH_ENTITY_TYPES,
  SEARCH_REGISTRY,
  groupOf,
  isSearchEntityType,
  typeSupportsFilter,
} from './registry';

/**
 * The registry exists in two halves — this file and the SQL `search_project_entity()`
 * branches. They are only useful if they agree, and nothing in the type system can make
 * them agree, so it is asserted here against the migration source.
 */
const migrationDir = path.join(process.cwd(), 'supabase/migrations');

function readMigration(name: string): string {
  return fs.readFileSync(path.join(migrationDir, name), 'utf8');
}

describe('searchable content registry', () => {
  it('covers exactly the entity types the database projects', () => {
    const sql = [
      readMigration('20260912120000_search_projection.sql'),
      readMigration('20261111223000_search_organizations.sql'),
    ].join('\n');
    // The trigger adapter's table -> type mapping is the authoritative list.
    const mapped = Array.from(
      sql.matchAll(/WHEN '[a-z_]+' THEN '([a-z_]+)'/g),
      (match) => match[1],
    );
    const sqlTypes = new Set(mapped);

    expect(sqlTypes.size).toBeGreaterThan(0);
    // Drop migration 20261204231000 removes turismo_journey from search_project_entity; the
    // trigger map in older files may still list it until that tip is what production applies.
    const workerTypes = new Set(SEARCH_ENTITY_TYPES);
    const dropSql = readMigration('20261204231000_drop_turismo_experience_journeys.sql');
    expect(dropSql).toContain('search_project_entity');
    expect(dropSql).not.toMatch(/WHEN 'turismo_journey' THEN/);
    expect(workerTypes.has('turismo_journey' as typeof SEARCH_ENTITY_TYPES[number])).toBe(false);
    const sqlForWorker = new Set([...sqlTypes].filter((type) => type !== 'turismo_journey'));
    expect([...sqlForWorker].sort()).toEqual([...workerTypes].sort());
  });

  it('gives every type a hydration branch in the RPC', () => {
    const sql = [
      readMigration('20260912121000_search_retrieval_and_hydration.sql'),
      readMigration('20261111223000_search_organizations.sql'),
    ].join('\n');
    for (const type of SEARCH_ENTITY_TYPES) {
      expect(sql, `hydration branch for ${type}`).toContain(`'${type}'`);
    }
  });

  it('gives every type a bucket in the hydration RPC', () => {
    const sql = [
      readMigration('20260912121000_search_retrieval_and_hydration.sql'),
      readMigration('20261111223000_search_organizations.sql'),
    ].join('\n');
    for (const type of SEARCH_ENTITY_TYPES) {
      if (type === 'organization') {
        expect(sql, `bucket for ${type}`).toContain('organization_ids');
        continue;
      }
      expect(sql, `bucket for ${type}`).toMatch(new RegExp(`WHERE t = '${type}'`));
    }
  });

  it('accepts only registered types', () => {
    for (const type of SEARCH_ENTITY_TYPES) expect(isSearchEntityType(type)).toBe(true);
    for (const bad of ['users', 'profiles', 'PROFILE', '', null, undefined, 42, {}]) {
      expect(isSearchEntityType(bad)).toBe(false);
    }
  });

  it('only advertises filters that the projection has a real column for', () => {
    // country/city/category are the only three the projection carries. A filter outside
    // that set would be a promise the database cannot keep.
    const allowed = new Set(['country', 'city', 'category']);
    for (const type of SEARCH_ENTITY_TYPES) {
      for (const filter of SEARCH_REGISTRY[type].filters) {
        expect(allowed.has(filter), `${type}.${filter}`).toBe(true);
      }
    }
  });

  it('keeps reference data below real content', () => {
    // A country row is a navigation shortcut, never the answer to "jobs in Germany".
    const countryWeight = SEARCH_REGISTRY.country.baseWeight;
    for (const type of SEARCH_ENTITY_TYPES) {
      if (type === 'country') continue;
      expect(SEARCH_REGISTRY[type].baseWeight).toBeGreaterThan(countryWeight);
    }
  });

  it('assigns every type to a group', () => {
    for (const type of SEARCH_ENTITY_TYPES) {
      expect(typeof groupOf(type)).toBe('string');
      expect(groupOf(type).length).toBeGreaterThan(0);
    }
  });

  it('reports filter support per type', () => {
    expect(typeSupportsFilter('job', 'country')).toBe(true);
    expect(typeSupportsFilter('post', 'country')).toBe(false);
  });
});

describe('database security posture', () => {
  const projection = readMigration('20260912120000_search_projection.sql');
  const rpcs = readMigration('20260912121000_search_retrieval_and_hydration.sql');

  it('keeps the projection table unreachable by clients', () => {
    expect(projection).toContain('ENABLE ROW LEVEL SECURITY');
    expect(projection).toContain('REVOKE ALL ON TABLE public.search_documents FROM anon, authenticated');
    expect(projection).not.toMatch(/CREATE POLICY[\s\S]*search_documents/);
  });

  it('keeps hydration SECURITY INVOKER', () => {
    // This is the line that makes every source table's RLS apply under the caller's JWT.
    const hydrate = rpcs.slice(rpcs.indexOf('FUNCTION public.search_hydrate_v1'));
    const body = hydrate.slice(0, hydrate.indexOf('$function$;'));
    expect(body).not.toContain('SECURITY DEFINER');
  });

  it('never grants a search function to anon', () => {
    for (const fn of ['search_candidates_v1', 'search_hydrate_v1', 'search_query_v1', 'search_suggest_v1']) {
      expect(rpcs).toContain(`REVOKE ALL ON FUNCTION public.${fn}`);
      expect(rpcs).not.toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}[^;]*TO anon`));
    }
  });

  it('pins search_path on every search function', () => {
    const definitions = rpcs.match(/CREATE OR REPLACE FUNCTION public\.search_[\s\S]*?AS \$function\$/g) ?? [];
    expect(definitions.length).toBeGreaterThanOrEqual(4);
    for (const definition of definitions) {
      expect(definition).toContain("SET search_path TO 'pg_catalog', 'public'");
    }
  });

  it('escapes LIKE metacharacters so a query cannot enumerate the projection', () => {
    // '%' and '_' in an unescaped LIKE turn a search into a full scan of every row.
    expect(rpcs).toContain("replace(replace(replace(v_term, '\\', '\\\\'), '%', '\\%'), '_', '\\_')");
  });

  it('uses websearch_to_tsquery, which cannot raise on malformed input', () => {
    expect(rpcs).toContain('websearch_to_tsquery');
    expect(rpcs).not.toMatch(/[^_]to_tsquery\(/);
  });

  it('excludes blocked and muted people at both retrieval and hydration', () => {
    expect(rpcs).toContain('rec_excluded_user_ids');
    // Two independent exclusions: candidates supplied by AI Search never pass through the
    // retrieval function, so hydration must repeat the check.
    const occurrences = rpcs.match(/v_excluded/g) ?? [];
    expect(occurrences.length).toBeGreaterThanOrEqual(4);
  });
});
