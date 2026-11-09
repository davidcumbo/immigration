import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GuideChapter } from './chapters';
import { ADS_GUIDE_CHAPTERS, BUSINESS_GUIDE_CHAPTERS, GUIDE_CHAPTER_NAMES, SOCIAL_GUIDE_CHAPTERS } from './core';
import { SOCIAL_CHAPTERS } from './social/chapters';
import { ADS_CHAPTERS } from '../ads/guide/chapters';
import { BUSINESS_CHAPTERS } from '../business/guide/chapters';
import socialEn from '../lib/i18n/locales/en';
import socialPt from '../lib/i18n/locales/pt';
import socialFr from '../lib/i18n/locales/fr';
import socialEs from '../lib/i18n/locales/es';
import socialSw from '../lib/i18n/locales/sw';
import adsEn from '../ads/i18n/en';
import adsPt from '../ads/i18n/pt';
import adsFr from '../ads/i18n/fr';
import adsEs from '../ads/i18n/es';
import adsSw from '../ads/i18n/sw';
import bizEn from '../business/i18n/en';
import bizPt from '../business/i18n/pt';
import bizFr from '../business/i18n/fr';
import bizEs from '../business/i18n/es';
import bizSw from '../business/i18n/sw';

/**
 * The guide in all three products, checked against the code it points at: the chapter lists match the
 * database's, every sentence exists in every language of that product, and every `data-guide` marker a
 * chapter names is really drawn somewhere in that product's source — a renamed or removed control fails
 * here instead of leaving a chapter that can never open.
 */

const ROOT = join(__dirname, '..', '..');
const MIGRATION = readFileSync(join(ROOT, 'supabase/migrations/20261107190000_first_visit_guide_products.sql'), 'utf8');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

/** The markers a source tree draws: `data-guide="x"`, `guide="x"`, and template prefixes `data-guide={\`x-${…}\`}`. */
function drawnMarkers(dirs: string[]): { exact: Set<string>; prefixes: string[] } {
  const exact = new Set<string>();
  const prefixes: string[] = [];
  for (const file of dirs.flatMap((dir) => sources(join(ROOT, dir)))) {
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/(?:data-guide|\bguide)=(?:"([a-z0-9-]+)"|\{?['`"]([a-z0-9-]+)['`"]\}?)/g)) exact.add(m[1] ?? m[2]);
    for (const m of text.matchAll(/(?:data-guide|\bguide)=\{`([a-z0-9-]+)\$\{/g)) prefixes.push(m[1]);
    // A conditional marker: data-guide={x ? 'name' : undefined} — every quoted word in the expression.
    for (const m of text.matchAll(/data-guide=\{([^}]*)\}/g)) {
      for (const word of m[1].matchAll(/'([a-z0-9-]+)'/g)) exact.add(word[1]);
    }
  }
  return { exact, prefixes };
}

function markersOf(chapters: readonly GuideChapter[]): string[] {
  return [...new Set(chapters.flatMap((c) => c.steps.flatMap((s) => [
    ...s.targets.map((t) => t.selector),
    ...(s.passedWhen ? [s.passedWhen] : []),
  ])).flatMap((selector) => [...selector.matchAll(/\[data-guide="([a-z0-9-]+)"\]/g)].map((m) => m[1])))];
}

const PRODUCTS = [
  { name: 'social', chapters: SOCIAL_CHAPTERS, names: SOCIAL_GUIDE_CHAPTERS, dirs: ['src/components', 'src/pages', 'src/panfiloChat'],
    dictionaries: [socialEn, socialPt, socialFr, socialEs, socialSw], extra: ['guideLater', 'guideIgnore', 'guideStepCount'] },
  { name: 'HIMMIH Ads', chapters: ADS_CHAPTERS, names: ADS_GUIDE_CHAPTERS, dirs: ['src/ads'],
    dictionaries: [adsEn, adsPt, adsFr, adsEs, adsSw], extra: ['guide.later', 'guide.ignore', 'guide.stepCount'] },
  { name: 'HIMMIH Business', chapters: BUSINESS_CHAPTERS, names: BUSINESS_GUIDE_CHAPTERS, dirs: ['src/business'],
    dictionaries: [bizEn, bizPt, bizFr, bizEs, bizSw], extra: ['guide.later', 'guide.ignore', 'guide.stepCount'] },
] as const;

describe('the guide in every product', () => {
  it('lists, in total, exactly the chapters the database accepts', () => {
    const inMigration = [...MIGRATION.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).filter((n) => (GUIDE_CHAPTER_NAMES as readonly string[]).includes(n));
    expect(new Set(inMigration)).toEqual(new Set(GUIDE_CHAPTER_NAMES));
    expect(new Set(GUIDE_CHAPTER_NAMES).size).toBe(GUIDE_CHAPTER_NAMES.length);
  });

  for (const product of PRODUCTS) {
    describe(product.name, () => {
      it('defines exactly its own chapters, in the core list', () => {
        expect(product.chapters.map((c) => c.name)).toEqual([...product.names]);
      });

      it('has every sentence in every language', () => {
        const keys = [...product.extra, ...product.chapters.flatMap((c) => c.steps.flatMap((s) => s.targets.map((t) => t.text)))];
        for (const dictionary of product.dictionaries) {
          for (const key of keys) expect(dictionary[key], key).toBeTruthy();
        }
      });

      it('points only at markers its own pages really draw', () => {
        const { exact, prefixes } = drawnMarkers([...product.dirs]);
        const missing = markersOf(product.chapters).filter((name) => !exact.has(name) && !prefixes.some((p) => name.startsWith(p)));
        expect(missing, `markers no page of ${product.name} draws`).toEqual([]);
      });
    });
  }

  it('keeps each product to its own name prefix, so its gateway door reaches only its chapters', () => {
    expect(ADS_GUIDE_CHAPTERS.every((n) => n.startsWith('ads_'))).toBe(true);
    expect(BUSINESS_GUIDE_CHAPTERS.every((n) => n.startsWith('biz_'))).toBe(true);
    expect(SOCIAL_GUIDE_CHAPTERS.some((n) => n.startsWith('ads_') || n.startsWith('biz_'))).toBe(false);
  });
});

