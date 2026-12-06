import { describe, expect, it } from 'vitest';
import { guidePlainText } from '../reading/inline';
import type { ProductEducationLang } from '../reading/types';
import {
  BUSINESS_EDUCATION,
  BUSINESS_EDUCATION_SECTION_IDS,
  BUSINESS_EDUCATION_UPDATED,
} from './business';

const LANGS: ProductEducationLang[] = ['pt', 'en', 'es', 'fr', 'sw'];

const BANNED = new RegExp(
  ['cla' + 'ude', 'gem' + 'ini', 'glm', 'ha' + 'iku', 'son' + 'net', 'g' + 'pt-', 'lla' + 'ma', 'anth' + 'ropic', 'op' + 'enai'].join('|'),
  'i',
);

function guidePlain(lang: ProductEducationLang): string {
  const guide = BUSINESS_EDUCATION[lang];
  return guidePlainText(
    [
      guide.heroTitle,
      guide.seoDescription,
      guide.intro,
      ...guide.sections.flatMap((section) => [
        section.heading,
        section.quote ?? '',
        ...section.paragraphs,
        ...(section.examples ?? []),
        ...(section.tables ?? []).flatMap((table) => [
          table.caption,
          ...table.head,
          ...table.rows.flat(),
        ]),
        ...(section.items ?? []),
        ...(section.alerts ?? []),
      ]),
    ].join('\n'),
  );
}

describe('BUSINESS_EDUCATION', () => {
  it('ships the same section ids and chrome across languages', () => {
    expect(BUSINESS_EDUCATION_UPDATED).toBe('2026-12-06');
    expect([...BUSINESS_EDUCATION_SECTION_IDS]).toEqual([
      'start',
      'organization',
      'verification',
      'plan',
      'members',
      'jobs',
      'talents',
      'conexoes',
      'advocacia',
      'panfilo',
      'payments',
      'rules',
    ]);
    for (const lang of LANGS) {
      const guide = BUSINESS_EDUCATION[lang];
      expect(guide.sections.map((s) => s.id)).toEqual([...BUSINESS_EDUCATION_SECTION_IDS]);
      expect(guide.seoDescription).not.toContain('**');
      expect(guide.a11yTextSize).not.toContain('**');
      for (const chrome of [
        guide.title,
        guide.filterThemes,
        guide.filterAll,
        guide.themeLabel,
        guide.searchPlaceholder,
        guide.emptySearch,
        guide.examplesLabel,
      ]) {
        expect(chrome, lang).not.toContain('**');
      }
      for (const section of guide.sections) {
        expect(section.paragraphs.length, `${lang} ${section.id}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('keeps matching paragraph/example/item/alert/table counts across languages', () => {
    const pt = BUSINESS_EDUCATION.pt.sections;
    for (const lang of LANGS) {
      const sections = BUSINESS_EDUCATION[lang].sections;
      expect(sections.length).toBe(pt.length);
      for (let i = 0; i < pt.length; i++) {
        expect(sections[i].paragraphs.length, `${lang} ${pt[i].id} paragraphs`).toBe(pt[i].paragraphs.length);
        expect(sections[i].examples?.length ?? 0, `${lang} ${pt[i].id} examples`).toBe(pt[i].examples?.length ?? 0);
        expect(sections[i].tables?.length ?? 0, `${lang} ${pt[i].id} tables`).toBe(pt[i].tables?.length ?? 0);
        const ptTables = pt[i].tables ?? [];
        const langTables = sections[i].tables ?? [];
        for (let t = 0; t < ptTables.length; t++) {
          expect(langTables[t].head.length, `${lang} ${pt[i].id} table ${t} head`).toBe(ptTables[t].head.length);
          expect(langTables[t].rows.length, `${lang} ${pt[i].id} table ${t} rows`).toBe(ptTables[t].rows.length);
          for (let r = 0; r < ptTables[t].rows.length; r++) {
            expect(langTables[t].rows[r].length, `${lang} ${pt[i].id} table ${t} row ${r}`).toBe(
              ptTables[t].rows[r].length,
            );
          }
        }
        expect(sections[i].items?.length ?? 0, `${lang} ${pt[i].id} items`).toBe(pt[i].items?.length ?? 0);
        expect(sections[i].alerts?.length ?? 0, `${lang} ${pt[i].id} alerts`).toBe(pt[i].alerts?.length ?? 0);
      }
    }
  });

  it('includes plan worked examples, comparison tables and enough plain text per language', () => {
    for (const lang of LANGS) {
      const plan = BUSINESS_EDUCATION[lang].sections.find((s) => s.id === 'plan');
      const panfilo = BUSINESS_EDUCATION[lang].sections.find((s) => s.id === 'panfilo');
      const payments = BUSINESS_EDUCATION[lang].sections.find((s) => s.id === 'payments');
      expect((plan?.examples?.length ?? 0), lang).toBeGreaterThanOrEqual(1);
      expect((plan?.tables?.length ?? 0), lang).toBeGreaterThanOrEqual(2);
      expect((panfilo?.tables?.length ?? 0), lang).toBeGreaterThanOrEqual(1);
      expect((payments?.tables?.length ?? 0), lang).toBeGreaterThanOrEqual(1);
      expect(guidePlain(lang).length, lang).toBeGreaterThan(800);
      expect(guidePlain(lang), lang).not.toMatch(BANNED);
    }
  });
});
