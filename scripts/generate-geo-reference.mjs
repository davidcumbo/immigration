// Generates the platform's geography reference — every inhabited country and its cities — from
// one source, so the browser, the database and the recommendation engine can never disagree.
//
//   node scripts/generate-geo-reference.mjs <geonames-dump-dir>
//
// The dump dir holds the GeoNames files (https://download.geonames.org/export/dump/, CC-BY 4.0):
//   cities5000.txt         every place with more than 5 000 people (~70 000)
//   countryInfo.txt        ISO codes, continent, population
//   admin1CodesASCII.txt   first-level divisions (province / state / district)
//   alternateNamesV2.txt   names per language (785 MB unzipped; streamed, never loaded whole)
// None of it is shipped: these files stay on the machine that runs the script.
//
// Outputs:
//   src/lib/geo/countries.generated.ts    ISO code → names in pt/en/es/fr/sw + continent (the UI's list)
//   supabase/seed/geo_countries.json      the same, for the countries migration
//   supabase/seed/geo_city_index.json.gz  per country: every city id + its Portuguese name (database)
//   public/geo/v1/cities/<CC>.json        one small file per country, for the city picker
//
// NOTHING MAY WEIGH ON THE PLATFORM (owner, 2026-10-09). Hence:
//   - The database gets ONE ROW PER COUNTRY (an array of ids and an array of names), not one row
//     per city: about 1 MB instead of ~10 MB, and it is read only when someone saves a profile.
//   - A picker file has no population (the rows are already ordered by it), dictionary-encodes the
//     region names, and carries at most three extra search terms per city.
//   - A picker file has a size BUDGET. A country above it keeps its biggest cities, and the script
//     says how many it dropped — a silent cap would read as "covered everything". A dropped place is
//     still in the database index, so it stays valid if it ever arrives another way.
//
// WHY COUNTRY NAMES COME FROM Intl, NOT FROM GeoNames: Intl.DisplayNames is Unicode CLDR — the
// same names the reader's phone shows — in every language the platform speaks.
//
// WHY ONLY *PREFERRED* CITY NAMES ARE SHOWN: GeoNames carries many alternates per language, some of
// them old spellings or transliterations. A city is displayed in the reader's language only when
// GeoNames marks that name as the preferred one ("Lisboa", "Londres", "Bruxelas"); other alternates
// still work as SEARCH terms, so typing "Lisboa" always finds it.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import zlib from 'node:zlib';

const SRC = process.argv[2];
if (!SRC) {
  console.error('usage: node scripts/generate-geo-reference.mjs <geonames-dump-dir>');
  process.exit(2);
}
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const LANGS = ['pt', 'en', 'es', 'fr', 'sw'];
const INTL_LOCALE = { pt: 'pt-PT', en: 'en', es: 'es', fr: 'fr', sw: 'sw' };

/** A picker file, gzipped, may not exceed this. The biggest cities are kept when it would. */
const PICKER_GZIP_BUDGET = 32 * 1024;
/** Extra search terms per city, beyond its name and its localized names. */
const MAX_TERMS = 3;

/** GeoNames continent codes → the platform's five continents. Antarctica has no platform continent. */
const CONTINENT = { AF: 'africa', AS: 'asia', EU: 'europe', NA: 'america', SA: 'america', OC: 'oceania', AN: null };

/** Must stay identical to normalizeGeoText in src/lib/geo/search.ts. */
export function normalizeGeoText(value) {
  return value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

const readTsv = (file) => fs.readFileSync(path.join(SRC, file), 'utf8')
  .split('\n').filter((line) => line && !line.startsWith('#')).map((line) => line.split('\t'));

// ── Countries ────────────────────────────────────────────────────────────────────────────────
// THE COUNTRY LIST IS THE ADS LIST (owner, 2026-10-09: "há um sistema de países que é utilizado no
// ads"). Its ISO codes are the platform's single definition of a country; GeoNames' countryInfo
// still carries dissolved ones (AN Netherlands Antilles, CS Serbia and Montenegro) that would
// otherwise duplicate Curaçao and Serbia.
const ADS_CODES = new Set([...fs.readFileSync(path.join(ROOT, 'src/lib/ads/countryNames.generated.ts'), 'utf8')
  .matchAll(/"([A-Z]{2})"\s*[,}\n]/g)].map((match) => match[1]));
if (ADS_CODES.size < 240) throw new Error(`the ads country list looks wrong (${ADS_CODES.size} codes)`);

/**
 * Portuguese names. The 105 countries the platform already had keep EXACTLY the names it stores
 * (supabase/seed/countries_platform_names.json — "República Democrática do Congo", "Qatar",
 * "Sri Lanka"), so a profile's stored country and the list on screen can never differ. The rest
 * use Unicode CLDR's European Portuguese, as the platform does ("Polónia", "Quénia"), except where
 * that spelling is unfamiliar to almost everyone and the platform's own habit is the international
 * form. Politically sensitive names stay CLDR's neutral ones.
 */
const PLATFORM_PT = JSON.parse(fs.readFileSync(path.join(ROOT, 'supabase/seed/countries_platform_names.json'), 'utf8'));
const PT_OVERRIDES = {
  AX: 'Ilhas Åland', BS: 'Bahamas', CG: 'República do Congo', CW: 'Curaçao', GG: 'Guernsey',
  GU: 'Guam', HK: 'Hong Kong', LI: 'Liechtenstein', MO: 'Macau', MS: 'Montserrat', NU: 'Niue',
  TK: 'Tokelau', YT: 'Mayotte',
};
/** CLDR's long "special administrative region" forms, in every language. */
const ALL_LANG_OVERRIDES = {
  HK: { en: 'Hong Kong', es: 'Hong Kong', fr: 'Hong Kong', sw: 'Hong Kong' },
  MO: { en: 'Macao', es: 'Macao', fr: 'Macao', sw: 'Makau' },
};

const displayNames = Object.fromEntries(LANGS.map((lang) => [lang, new Intl.DisplayNames([INTL_LOCALE[lang]], { type: 'region' })]));
const countries = [];
for (const row of readTsv('countryInfo.txt')) {
  const code = row[0];
  const population = Number(row[7]);
  const continent = CONTINENT[row[8]] ?? null;
  // Not an ISO country today, or uninhabited (Bouvet Island…), or outside the platform's five
  // continents (South Georgia, French Southern Territories): nobody's origin or destination.
  if (!ADS_CODES.has(code) || !(population > 0) || !continent) continue;
  const names = {};
  for (const lang of LANGS) {
    const name = displayNames[lang].of(code);
    names[lang] = ALL_LANG_OVERRIDES[code]?.[lang] ?? (name && name !== code ? name : row[4]);
  }
  names.pt = PLATFORM_PT[code] ?? PT_OVERRIDES[code] ?? names.pt;
  countries.push({ code, continent, names });
}
const missingPlatform = Object.keys(PLATFORM_PT).filter((code) => !countries.some((c) => c.code === code));
if (missingPlatform.length) throw new Error(`platform countries missing from the list: ${missingPlatform.join(' ')}`);
countries.sort((a, b) => a.names.pt.localeCompare(b.names.pt, 'pt'));
const countryCodes = new Set(countries.map((c) => c.code));
console.log(`countries: ${countries.length}`);

// ── Cities ───────────────────────────────────────────────────────────────────────────────────
const admin1 = new Map(readTsv('admin1CodesASCII.txt').map((row) => [row[0], row[1]]));
const cities = new Map();
for (const row of readTsv('cities5000.txt')) {
  const cc = row[8];
  if (!countryCodes.has(cc)) continue;
  const id = Number(row[0]);
  cities.set(id, {
    id,
    cc,
    name: row[1],
    ascii: row[2],
    region: admin1.get(`${cc}.${row[10]}`) ?? '',
    population: Number(row[14]) || 0,
    candidates: Object.fromEntries(LANGS.map((lang) => [lang, []])),
    preferred: {},
    terms: [],
  });
}
console.log(`cities: ${cities.size}`);

const alt = readline.createInterface({ input: fs.createReadStream(path.join(SRC, 'alternateNamesV2.txt')), crlfDelay: Infinity });
for await (const line of alt) {
  const col = line.split('\t');
  const lang = col[2];
  if (!LANGS.includes(lang)) continue;
  const city = cities.get(Number(col[1]));
  if (!city) continue;
  // Colloquial ("Big Apple") and historic ("Léopoldville") names are neither shown nor searched.
  if (col[6] === '1' || col[7] === '1') continue;
  const name = col[3].trim();
  if (!name || name.length > 60) continue;
  city.candidates[lang].push({ name, preferred: col[4] === '1', short: col[5] === '1' });
}

/**
 * The name a city is SHOWN under in each language. GeoNames' "preferred" flag is rare (it marked
 * Lisboa but not Londres, Roma or Bruxelas), so: the preferred name when there is one; otherwise
 * the language's name when it has exactly ONE (those come from Wikipedia titles and are reliable
 * alone); otherwise — several names, none preferred — the default, rather than a guess. Short
 * forms ("NYC") are never shown. Every other name stays a search term.
 */
for (const city of cities.values()) {
  for (const lang of LANGS) {
    const full = city.candidates[lang].filter((c) => !c.short);
    const preferred = full.find((c) => c.preferred);
    const distinct = [...new Set(full.map((c) => c.name))];
    const chosen = preferred ? preferred.name : distinct.length === 1 ? distinct[0] : null;
    if (chosen) city.preferred[lang] = chosen;
    for (const c of city.candidates[lang]) if (c.name !== chosen) city.terms.push(c.name);
  }
  delete city.candidates;
}

// ── Outputs ──────────────────────────────────────────────────────────────────────────────────
const write = (rel, data) => {
  const file = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
};

write('src/lib/geo/countries.generated.ts', [
  '// GENERATED by scripts/generate-geo-reference.mjs from Unicode CLDR (names) and GeoNames',
  '// (continent). Do not edit by hand: re-run the script.',
  "import type { GeoCountry } from './types';",
  '',
  `export const GEO_COUNTRIES: readonly GeoCountry[] = ${JSON.stringify(countries)};`,
  '',
].join('\n'));
write('supabase/seed/geo_countries.json', JSON.stringify(countries.map(({ code, continent, names }) => ({ code, continent, name_pt: names.pt })), null, 1));

const byCountry = new Map();
for (const city of cities.values()) {
  if (!byCountry.has(city.cc)) byCountry.set(city.cc, []);
  byCountry.get(city.cc).push(city);
}

// The database index: every city of every country — a superset of what any picker offers, so a
// city the picker shows can always be saved.
const index = {};
for (const [cc, list] of byCountry) {
  list.sort((a, b) => a.id - b.id);
  index[cc] = { ids: list.map((c) => c.id), names: list.map((c) => c.preferred.pt ?? c.name) };
}
write('supabase/seed/geo_city_index.json.gz', zlib.gzipSync(JSON.stringify(index), { level: 9 }));

/** One picker row: [id, name, regionIndex, localized?, terms?] — trailing empties omitted. */
function pickerRow(city, regionIndex) {
  const localized = Object.fromEntries(Object.entries(city.preferred).filter(([, name]) => name !== city.name));
  const known = new Set([city.name, ...Object.values(localized)].map(normalizeGeoText));
  const terms = [];
  for (const term of [city.ascii, ...city.terms]) {
    const key = normalizeGeoText(term);
    if (!key || known.has(key)) continue;
    known.add(key);
    terms.push(term);
    if (terms.length >= MAX_TERMS) break;
  }
  const row = [city.id, city.name, regionIndex];
  if (terms.length) row.push(Object.keys(localized).length ? localized : 0, terms);
  else if (Object.keys(localized).length) row.push(localized);
  return row;
}

function pickerFile(cc, list, extra = {}) {
  const regions = [];
  const regionIndex = new Map();
  const rows = list.map((city) => {
    if (!regionIndex.has(city.region)) {
      regionIndex.set(city.region, regions.length);
      regions.push(city.region);
    }
    return pickerRow(city, regionIndex.get(city.region));
  });
  return JSON.stringify({ v: 1, cc, r: regions, c: rows, ...extra });
}

/** The first character of every name a city can be searched by — a city lives in each of those buckets. */
function searchInitials(city) {
  const initials = new Set();
  for (const name of [city.name, city.ascii, ...Object.values(city.preferred), ...city.terms]) {
    const key = normalizeGeoText(name);
    if (key) initials.add(key[0]);
  }
  return initials;
}

const gzipBytes = (body) => zlib.gzipSync(body, { level: 9 }).length;
let totalGzip = 0;
let largest = { file: '', bytes: 0 };
const track = (file, body) => {
  const bytes = gzipBytes(body);
  totalGzip += bytes;
  if (bytes > largest.bytes) largest = { file, bytes };
  write(`public/geo/v1/cities/${file}`, body);
};
const split = [];
for (const [cc, list] of byCountry) {
  // Biggest first: the first matches a reader sees are the places people actually live.
  list.sort((a, b) => b.population - a.population || a.name.localeCompare(b.name));
  let keep = list.length;
  let body = pickerFile(cc, list);
  while (gzipBytes(body) > PICKER_GZIP_BUDGET && keep > 50) {
    keep = Math.floor(keep * 0.9);
    body = pickerFile(cc, list.slice(0, keep));
  }
  if (keep === list.length) {
    track(`${cc}.json`, body);
    continue;
  }
  // Too many for one file. The biggest cities stay in the country file, which the picker loads on
  // focus; every other city goes to small files by first letter, fetched only when a query starts
  // with that letter. Nothing is dropped — the download per interaction just gets smaller.
  const rest = list.slice(keep);
  const buckets = new Map();
  for (const city of rest) {
    for (const initial of searchInitials(city)) {
      if (!buckets.has(initial)) buckets.set(initial, []);
      buckets.get(initial).push(city);
    }
  }
  const letters = [...buckets.keys()].sort();
  track(`${cc}.json`, pickerFile(cc, list.slice(0, keep), { more: letters }));
  for (const letter of letters) track(`${cc}/${letter}.json`, pickerFile(cc, buckets.get(letter)));
  split.push(`${cc}: ${keep} biggest in the country file, ${rest.length} more in ${letters.length} letter files`);
}
console.log(`picker: ${(totalGzip / 1024 / 1024).toFixed(2)} MB gzipped across every file; largest single file ${largest.file} ${(largest.bytes / 1024).toFixed(1)} KB`);
console.log(split.length ? `split by letter (no city dropped):\n  ${split.join('\n  ')}` : 'no country needed splitting');
const withPt = [...cities.values()].filter((c) => c.preferred.pt && c.preferred.pt !== c.name).length;
console.log(`cities shown in Portuguese under a name other than the default: ${withPt}`);
for (const id of [2267057, 2643743, 3169070, 2800866, 2867714, 2660646, 3369157, 1816670, 524901, 5128581, 2240449, 1040652]) {
  const c = cities.get(id);
  if (c) console.log(`  ${c.name} → pt "${c.preferred.pt ?? '-'}" fr "${c.preferred.fr ?? '-'}" es "${c.preferred.es ?? '-'}"`);
}
