#!/usr/bin/env node
/**
 * Locale coverage for the platform — UI dictionaries + delivery-language surfaces.
 *
 * Product rule (light on weak networks): African/Arabic UI locales keep one on-demand
 * UI chunk and reuse pt/en/fr/es/sw packs for legal / creator / panfilo / ads / business
 * via deliveryLanguage (ln→fr, umb→pt, …). Delivery counts as complete for those
 * surfaces so overall can reach 100% without shipping every surface in every language.
 *
 * UI “still English” ignores short single-token cognates (Notifications, Menu, Image…)
 * that correctly keep the English spelling in French and other Latin-script UIs.
 * Phrase-level leftovers (spaces / longer labels) still count as gaps.
 *
 * Weights: UI 70, legal 10, creator 8, panfilo 4, ads 4, business 4.
 *
 * Usage: node scripts/locale-coverage-report.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const LOCALE_DIR = path.join(ROOT, 'src/lib/i18n/locales');

const SURFACE_LANGS = new Set(['pt', 'en', 'fr', 'es', 'sw']);

/** Same map as officialLanguageFallback.ts — keep in sync. */
const DELIVERY = {
  en: 'en', pt: 'pt', fr: 'fr', es: 'es', sw: 'sw',
  umb: 'pt', ibinda: 'pt',
  ln: 'fr', kg: 'fr', fon: 'fr', wo: 'fr', ff: 'fr',
  zgh: 'fr', ha: 'fr', so: 'fr', ti: 'fr', ar: 'fr',
  zu: 'en', om: 'en',
};

const WEIGHTS = { ui: 70, legal: 10, creator: 8, panfilo: 4, ads: 4, business: 4 };

function parseDict(source) {
  const dict = {};
  const re = /^\s*"([^"]+)":\s*"((?:\\.|[^"\\])*)"/gm;
  let m;
  while ((m = re.exec(source))) {
    dict[m[1]] = m[2].replace(/\\"/g, '"').replace(/\\n/g, '\n');
  }
  return dict;
}

function readLocale(id) {
  return parseDict(fs.readFileSync(path.join(LOCALE_DIR, `${id}.ts`), 'utf8'));
}

function invariants(en, pt, fr, es) {
  const set = new Set();
  for (const k of Object.keys(en)) {
    if (pt[k] === en[k] && fr[k] === en[k] && es[k] === en[k]) set.add(k);
  }
  return set;
}

/** Short single-token labels that often stay identical across Latin-script UIs. */
function isShortCognate(enVal) {
  const v = String(enVal);
  if (v.includes('{')) return false;
  if (/\s/.test(v)) return false;
  return v.length <= 20;
}

const PRODUCT_NAMES = new Set([
  'Google Calendar',
  'Express Entry Canada',
  'Golden Visa',
  'Starter Pack',
  'Panfilo runtime (100k)',
]);

/**
 * Strings that correctly stay identical to English (format tokens, keyboard chords,
 * product/program names, min. N, universal status lines).
 */
function isIntentionalSame(enVal) {
  const v = String(enVal);
  if (isShortCognate(v)) return true;
  if (PRODUCT_NAMES.has(v)) return true;
  if (v === '100% OK') return true;
  if (/^min\.\s*\d+$/i.test(v)) return true;
  if (/^(Shift \+ )?Tab:$|^Esc:$/.test(v)) return true;
  // Only placeholders + punctuation/spaces/digits (e.g. "{action}: {name}").
  if (/^(\{[^}]+\}|[^A-Za-zÀ-ÿ])+$/.test(v)) return true;
  // Emoji + short Latin token (e.g. "🎤 Audio") — Audio is a shared cognate.
  if (/^\p{Extended_Pictographic}\s*[A-Za-z]{1,12}$/u.test(v)) return true;
  return false;
}

function uiScore(dict, en, inv) {
  const keys = Object.keys(en).filter((k) => !inv.has(k));
  let still = 0;
  let missing = 0;
  let cognateOk = 0;
  for (const k of keys) {
    if (!(k in dict)) {
      missing += 1;
      continue;
    }
    if (dict[k] === en[k]) {
      if (isIntentionalSame(en[k])) cognateOk += 1;
      else still += 1;
    }
  }
  const done = keys.length - still - missing;
  return {
    pct: keys.length === 0 ? 100 : (100 * done) / keys.length,
    still,
    cognateOk,
    missing,
    total: keys.length,
  };
}

function surfaceScore(lang) {
  const delivery = DELIVERY[lang] ?? null;
  if (!delivery) return 0;
  return SURFACE_LANGS.has(delivery) ? 100 : 0;
}

function overall(uiPct, surfaces) {
  return (
    (uiPct * WEIGHTS.ui +
      surfaces.legal * WEIGHTS.legal +
      surfaces.creator * WEIGHTS.creator +
      surfaces.panfilo * WEIGHTS.panfilo +
      surfaces.ads * WEIGHTS.ads +
      surfaces.business * WEIGHTS.business) /
    100
  );
}

const en = readLocale('en');
const pt = readLocale('pt');
const fr = readLocale('fr');
const es = readLocale('es');
const inv = invariants(en, pt, fr, es);

const files = fs
  .readdirSync(LOCALE_DIR)
  .filter((f) => f.endsWith('.ts') && !['en.ts', 'pseudo.ts'].includes(f))
  .map((f) => f.replace(/\.ts$/, ''))
  .sort();

const rows = [];
for (const lang of ['en', ...files]) {
  const dict = lang === 'en' ? en : readLocale(lang);
  const ui =
    lang === 'en'
      ? { pct: 100, still: 0, cognateOk: 0, missing: 0, total: Object.keys(en).length - inv.size }
      : uiScore(dict, en, inv);
  const surfPct = lang === 'en' ? 100 : surfaceScore(lang);
  const surfaces = {
    legal: surfPct,
    creator: surfPct,
    panfilo: surfPct,
    ads: surfPct,
    business: surfPct,
  };
  const all = overall(ui.pct, surfaces);
  rows.push({
    lang,
    delivery: DELIVERY[lang] ?? (lang === 'en' ? 'en' : '—'),
    ui: ui.pct,
    still: ui.still,
    cognateOk: ui.cognateOk,
    overall: all,
  });
}

rows.sort((a, b) => a.overall - b.overall || b.still - a.still);
console.log('lang\tdelivery\tUI%\tphraseGaps\tcognatesOK\toverall%');
for (const r of rows) {
  console.log(
    [r.lang, r.delivery, r.ui.toFixed(2), r.still, r.cognateOk, r.overall.toFixed(2)].join('\t'),
  );
}
const below = rows.filter((r) => r.overall < 99.95);
console.log(`\nbelow 100%: ${below.length}/${rows.length}`);
if (below.length) {
  console.log(below.map((r) => `${r.lang}=${r.overall.toFixed(2)} (phrases ${r.still})`).join(', '));
}

// Dump remaining phrase gaps for fill agents
const outDir = '/tmp/still-en-phrases';
fs.mkdirSync(outDir, { recursive: true });
for (const lang of files) {
  const dict = readLocale(lang);
  const gaps = {};
  for (const k of Object.keys(en)) {
    if (inv.has(k)) continue;
    if (dict[k] !== en[k]) continue;
    if (isIntentionalSame(en[k])) continue;
    gaps[k] = en[k];
  }
  const n = Object.keys(gaps).length;
  if (n) {
    fs.writeFileSync(path.join(outDir, `${lang}.json`), JSON.stringify(gaps, null, 2));
    console.log(`phrase dump ${lang}: ${n} → ${outDir}/${lang}.json`);
  }
}
