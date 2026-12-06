import { describe, expect, it } from 'vitest';
import {
  CREATOR_EDUCATION,
  CREATOR_EDUCATION_SECTION_IDS,
  type CreatorEducationLang,
} from './creatorEducation';
import {
  SERVICE_CREATE_MIN_COMPANIONS,
  SPECIALIST_MIN_COMPANIONS,
} from '../lib/specialistCompanions';

const LANGS: CreatorEducationLang[] = ['pt', 'en', 'es', 'fr', 'sw'];

describe('creator education content', () => {
  it('ships every language with the same section ids and CTAs', () => {
    for (const lang of LANGS) {
      const guide = CREATOR_EDUCATION[lang];
      expect(guide.title.trim().length).toBeGreaterThan(3);
      expect(guide.intro.trim().length).toBeGreaterThan(40);
      expect(guide.sections.map((s) => s.id)).toEqual([...CREATOR_EDUCATION_SECTION_IDS]);
      for (const section of guide.sections) {
        expect(section.heading.trim().length).toBeGreaterThan(2);
        expect(section.paragraphs.length).toBeGreaterThan(0);
      }
      expect(guide.ctaPanfilo).toBeTruthy();
      expect(guide.ctaBusiness).toBeTruthy();
      expect(guide.ctaAds).toBeTruthy();
    }
  });

  it('states the real companions gates in every language', () => {
    for (const lang of LANGS) {
      const companions = CREATOR_EDUCATION[lang].sections.find((s) => s.id === 'companions');
      const services = CREATOR_EDUCATION[lang].sections.find((s) => s.id === 'services');
      const blob = `${companions?.paragraphs.join(' ') ?? ''} ${services?.paragraphs.join(' ') ?? ''}`;
      expect(blob).toContain(String(SPECIALIST_MIN_COMPANIONS));
      expect(blob).toContain(String(SERVICE_CREATE_MIN_COMPANIONS));
    }
  });

  it('covers comments, mentoring, rules, Panfilo, Business and Ads', () => {
    for (const id of ['engagement', 'mentoring', 'rules', 'panfilo', 'business', 'ads'] as const) {
      expect(CREATOR_EDUCATION_SECTION_IDS).toContain(id);
    }
  });

  it('stresses comment replies for engagement in every language', () => {
    for (const lang of LANGS) {
      const engagement = CREATOR_EDUCATION[lang].sections.find((s) => s.id === 'engagement');
      const blob = `${engagement?.paragraphs.join(' ') ?? ''} ${engagement?.items?.join(' ') ?? ''}`.toLowerCase();
      expect(
        /coment|comment|commentaire|comentario|maoni/.test(blob),
        `${lang} engagement must talk about comments`,
      ).toBe(true);
      expect((engagement?.items?.length ?? 0) >= 3).toBe(true);
    }
  });
});
