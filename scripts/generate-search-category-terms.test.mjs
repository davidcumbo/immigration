import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { specialistCategoryKeys, categoryTerms } from './generate-search-category-terms.mjs';

/**
 * The search index names each specialist category in four languages
 * (search_business_category_terms, 20261006130000_search_directory_text.sql). Those names are a
 * copy of the locale files, so this test holds them together: a new category, or a renamed one,
 * fails here until a migration carries the new list.
 */
const MIGRATIONS = path.resolve('supabase/migrations');
function latestDefinition() {
  const files = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files.reverse()) {
    const text = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8').replace(/\r\n/g, '\n');
    const at = text.indexOf('function public.search_business_category_terms(');
    if (at >= 0) return { file, text: text.slice(at, text.indexOf('$$;', at)) };
  }
  throw new Error('no migration defines search_business_category_terms');
}

describe('the category names the search index uses', () => {
  const { file, text } = latestDefinition();
  const indexed = new Map([...text.matchAll(/^\s+\('([A-Za-z]+)', '((?:[^']|'')*)'\)/gm)].map((m) => [m[1], m[2].replace(/''/g, "'")]));

  it('every category a specialist can choose has names in the locale files', () => {
    const terms = new Map(categoryTerms());
    for (const key of specialistCategoryKeys()) expect(terms.get(key), key).toBeTruthy();
  });

  it(`match the locale files (else: node scripts/generate-search-category-terms.mjs, into a new migration after ${file})`, () => {
    expect(Object.fromEntries(indexed)).toEqual(Object.fromEntries(categoryTerms()));
  });
});
