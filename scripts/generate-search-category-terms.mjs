// Prints the VALUES list of search_business_category_terms() — each specialist category key with
// its name in the four languages — from the locale files, so the search index can find "advogado"
// on a page whose category is the key `lawyer`.
//
//   node scripts/generate-search-category-terms.mjs
//
// The keys are SPECIALIST_CATEGORIES (src/lib/specialistCategories.ts). When a key or one of its
// names changes, scripts/generate-search-category-terms.test.mjs fails and points here: paste the
// output into a new migration that redefines the function (see 20261006130000_search_directory_text.sql).
import fs from 'node:fs';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (p) => fs.readFileSync(`${root}/${p}`, 'utf8').replace(/\r\n/g, '\n');

export function specialistCategoryKeys() {
  const source = read('src/lib/specialistCategories.ts');
  const start = source.indexOf('export const SPECIALIST_CATEGORIES');
  if (start < 0) throw new Error('SPECIALIST_CATEGORIES not found in src/lib/specialistCategories.ts');
  const block = source.slice(start, source.indexOf('];', start));
  return [...block.matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]);
}

export function localeLabels(lang) {
  const text = read(`src/lib/i18n/locales/${lang}.ts`);
  const labels = new Map();
  for (const m of text.matchAll(/^\s*"([^"]+)"\s*:\s*"((?:[^"\\]|\\.)*)"/gm)) labels.set(m[1], JSON.parse(`"${m[2]}"`));
  return labels;
}

/** The searchable names of one key: its four labels, each once, in a stable order. */
export function termsFor(key, locales) {
  const seen = new Set();
  const terms = [];
  for (const labels of locales) {
    const label = (labels.get(key) ?? '').trim();
    if (label && !seen.has(label.toLowerCase())) {
      seen.add(label.toLowerCase());
      terms.push(label);
    }
  }
  return terms.join(' ');
}

export function categoryTerms() {
  const locales = ['pt', 'en', 'es', 'fr'].map(localeLabels);
  return specialistCategoryKeys().map((key) => [key, termsFor(key, locales)]).filter(([, terms]) => terms);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  const sqlString = (value) => `'${value.replace(/'/g, "''")}'`;
  console.log(categoryTerms().map(([key, terms]) => `      (${sqlString(key)}, ${sqlString(terms)})`).join(',\n'));
}
