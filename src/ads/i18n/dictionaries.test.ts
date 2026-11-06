/**
 * The Ads dictionaries must stay interchangeable: `t()` returns the raw key for anything a
 * dictionary lacks, so a key added to en.ts and forgotten in fr.ts would ship "campaigns.title"
 * on a French screen. These tests make that — and a key used in code but never written — a
 * failing build instead of a visible bug.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './en';
import es from './es';
import fr from './fr';
import pt from './pt';
import sw from './sw';
import { ADS_LANGUAGES } from './language';

const DICTIONARIES = { en, pt, es, fr, sw } as const;
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('Ads dictionaries', () => {
  const reference = Object.keys(en).sort();

  it('has one dictionary for every language the switcher offers', () => {
    expect(Object.keys(DICTIONARIES).sort()).toEqual([...ADS_LANGUAGES].sort());
  });

  it.each(Object.entries(DICTIONARIES))('%s holds exactly the English keys', (_, dictionary) => {
    expect(Object.keys(dictionary).sort()).toEqual(reference);
  });

  it.each(Object.entries(DICTIONARIES))('%s has no empty strings', (_, dictionary) => {
    expect(Object.entries(dictionary).filter(([, value]) => !value.trim()).map(([key]) => key)).toEqual([]);
  });

  it.each(Object.entries(DICTIONARIES))('%s keeps every {placeholder} of the English string', (_, dictionary) => {
    const mismatched = reference.filter((key) => {
      // A plural `.one` may spell the number out ("une campagne") — only `.other` must keep {count}.
      if (key.endsWith('.one')) return placeholders(dictionary[key]).some((p) => !placeholders(en[key]).includes(p));
      return placeholders(dictionary[key]).join() !== placeholders(en[key]).join();
    });
    expect(mismatched).toEqual([]);
  });

  it('every plural has an .other form', () => {
    const plurals = reference.filter((key) => key.endsWith('.one')).map((key) => key.slice(0, -4));
    expect(plurals.filter((base) => !(`${base}.other` in en))).toEqual([]);
  });
});

/** Every non-test source file under src/ads. */
function adsSources(): Array<{ file: string; source: string }> {
  const root = path.join(process.cwd(), 'src', 'ads');
  const found: Array<{ file: string; source: string }> = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { walk(full); continue; }
      if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) continue;
      found.push({ file: path.relative(root, full), source: fs.readFileSync(full, 'utf8') });
    }
  };
  walk(root);
  return found;
}

describe('Ads code ↔ dictionary', () => {
  const sources = adsSources();

  it('every literal key used in src/ads exists in the English dictionary', () => {
    const missing: string[] = [];
    for (const { file, source } of sources) {
      for (const match of source.matchAll(/\b(tn?)\(\s*'([a-zA-Z][\w.]*)'/g)) {
        const [, fn, key] = match;
        if (!(fn === 'tn' ? `${key}.other` in en : key in en)) missing.push(`${file}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  // `t(`landing.category.${key}`)`: the full key is only known at runtime, but its fixed prefix
  // must name a family the dictionary actually has — this catches a typo in the prefix.
  it('every key built from a template has a matching family in the English dictionary', () => {
    const missing: string[] = [];
    for (const { file, source } of sources) {
      for (const match of source.matchAll(/\btn?\(\s*`([a-zA-Z][\w.]*)\$\{/g)) {
        const prefix = match[1];
        if (!Object.keys(en).some((key) => key.startsWith(prefix))) missing.push(`${file}: ${prefix}…`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('every code in the vocabulary maps, objectives, chart metrics and navigation has a translation', async () => {
    const { setActiveAdsLanguage } = await import('./runtime');
    const format = await import('../format');
    const { CHART_METRICS } = await import('../chartMetrics');
    const { ADS_NAV } = await import('../nav');
    for (const [language, dictionary] of Object.entries(DICTIONARIES)) {
      setActiveAdsLanguage(language as keyof typeof DICTIONARIES, dictionary);
      const untranslated: string[] = [];
      const check = (where: string, text: string) => { if (!text || /^[a-zA-Z]+\.[\w.]+$/.test(text)) untranslated.push(`${where}: ${text}`); };
      for (const name of ['STATUS_LABELS', 'ADVERTISER_TYPES', 'CTA_LABELS', 'ROLE_LABELS', 'VERIFICATION_LABELS', 'LEDGER_LABELS'] as const) {
        for (const [code, label] of Object.entries(format[name])) check(`${name}.${code}`, label);
      }
      for (const o of format.OBJECTIVES) { check(`objective ${o.code}`, o.label); check(`objective ${o.code}`, o.description); }
      for (const m of CHART_METRICS) check(`metric ${m.value}`, m.label);
      for (const item of ADS_NAV) check(`nav ${item.to}`, item.label);
      expect(untranslated, language).toEqual([]);
    }
  });
});
