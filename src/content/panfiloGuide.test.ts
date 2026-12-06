import { describe, expect, it } from 'vitest';
import { findInvalidInline, plainText } from './legal/inline';
import { PANFILO_GUIDE, type GuideLang } from './panfiloGuide';

const LANGS: GuideLang[] = ['pt', 'en', 'fr', 'es', 'sw'];
const BANNED = new RegExp(
  ['cla' + 'ude', 'gem' + 'ini', 'glm', 'ha' + 'iku', 'son' + 'net', 'g' + 'pt-', 'lla' + 'ma', 'anth' + 'ropic', 'op' + 'enai', '\\$\\d', '100[,.]?000', 'modelo de linguagem', 'language model'].join('|'),
  'i',
);

describe('PANFILO.ai guide', () => {
  it('uses the same sections in every language and names the page PANFILO.ai', () => {
    const ids = PANFILO_GUIDE.pt.sections.map((section) => section.id);
    expect(ids).toEqual(['what', 'problems', 'how', 'usage', 'limits']);
    for (const lang of LANGS) {
      const page = PANFILO_GUIDE[lang];
      expect(page.title).toBe('PANFILO.ai');
      expect(page.heroTitle.trim().length).toBeGreaterThan(8);
      expect(page.searchPlaceholder.trim().length).toBeGreaterThan(3);
      expect(page.filterThemes.trim().length).toBeGreaterThan(3);
      expect(page.filterAll.trim().length).toBeGreaterThan(3);
      expect(page.emptySearch.trim().length).toBeGreaterThan(8);
      expect(page.themeLabel.trim().length).toBeGreaterThan(2);
      expect(page.sections.map((section) => section.id)).toEqual(ids);
      const text = [
        page.heroTitle,
        page.intro,
        ...page.sections.flatMap((section) => [
          section.heading,
          section.quote ?? '',
          ...section.paragraphs,
          ...(section.items ?? []),
        ]),
      ].join('\n');
      expect(text, lang).not.toMatch(BANNED);
      expect(plainText(text).length, lang).toBeGreaterThan(400);
      for (const field of text.split('\n')) {
        expect(findInvalidInline(field), `${lang}: ${field.slice(0, 60)}`).toEqual([]);
      }
    }
  });
});
