import { describe, expect, it } from 'vitest';
import { guidePlainText } from '../reading/inline';
import type { ProductEducationLang } from '../reading/types';
import {
  ADS_EDUCATION,
  ADS_EDUCATION_SECTION_IDS,
  ADS_EDUCATION_UPDATED,
} from './ads';

const LANGS: ProductEducationLang[] = ['pt', 'en', 'es', 'fr', 'sw'];

const BANNED = new RegExp(
  ['cla' + 'ude', 'gem' + 'ini', 'glm', 'ha' + 'iku', 'son' + 'net', 'g' + 'pt-', 'lla' + 'ma', 'anth' + 'ropic', 'op' + 'enai'].join('|'),
  'i',
);

function guidePlain(lang: ProductEducationLang): string {
  const guide = ADS_EDUCATION[lang];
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
        ...(section.items ?? []),
        ...(section.alerts ?? []),
      ]),
    ].join('\n'),
  );
}

describe('ADS_EDUCATION', () => {
  it('ships the same section ids and chrome across languages', () => {
    expect(ADS_EDUCATION_UPDATED).toBe('2026-12-06');
    expect([...ADS_EDUCATION_SECTION_IDS]).toEqual([
      'start',
      'account',
      'deposit',
      'campaign',
      'creative',
      'budget',
      'spend',
      'audiences',
      'reports',
      'team',
      'troubleshoot',
    ]);
    for (const lang of LANGS) {
      const guide = ADS_EDUCATION[lang];
      expect(guide.sections.map((s) => s.id)).toEqual([...ADS_EDUCATION_SECTION_IDS]);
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

  it('keeps matching paragraph/example/item/alert counts across languages', () => {
    const pt = ADS_EDUCATION.pt.sections;
    for (const lang of LANGS) {
      const sections = ADS_EDUCATION[lang].sections;
      expect(sections.length).toBe(pt.length);
      for (let i = 0; i < pt.length; i++) {
        expect(sections[i].paragraphs.length, `${lang} ${pt[i].id} paragraphs`).toBe(pt[i].paragraphs.length);
        expect(sections[i].examples?.length ?? 0, `${lang} ${pt[i].id} examples`).toBe(pt[i].examples?.length ?? 0);
        expect(sections[i].items?.length ?? 0, `${lang} ${pt[i].id} items`).toBe(pt[i].items?.length ?? 0);
        expect(sections[i].alerts?.length ?? 0, `${lang} ${pt[i].id} alerts`).toBe(pt[i].alerts?.length ?? 0);
      }
    }
  });

  it('includes budget worked examples and enough plain text per language', () => {
    for (const lang of LANGS) {
      const budget = ADS_EDUCATION[lang].sections.find((s) => s.id === 'budget');
      expect((budget?.examples?.length ?? 0), lang).toBeGreaterThanOrEqual(1);
      expect(guidePlain(lang).length, lang).toBeGreaterThan(800);
      expect(guidePlain(lang), lang).not.toMatch(BANNED);
    }
  });
});
