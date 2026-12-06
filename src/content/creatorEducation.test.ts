import { describe, expect, it } from 'vitest';
import {
  CREATOR_EDUCATION,
  CREATOR_EDUCATION_SECTION_IDS,
  type CreatorEducationLang,
} from './creatorEducation';
import { findInvalidInline, plainText } from './legal/inline';
import {
  SERVICE_CREATE_MIN_COMPANIONS,
  SPECIALIST_MIN_COMPANIONS,
} from '../lib/specialistCompanions';

const LANGS: CreatorEducationLang[] = ['pt', 'en', 'es', 'fr', 'sw'];

function guideStrings(lang: CreatorEducationLang): string[] {
  const guide = CREATOR_EDUCATION[lang];
  return [
    guide.heroTitle,
    guide.seoDescription,
    guide.intro,
    guide.ctaPanfilo,
    guide.ctaBusiness,
    guide.ctaAds,
    ...guide.sections.flatMap((section) => [
      section.heading,
      section.quote,
      ...section.paragraphs,
      ...(section.items ?? []),
      ...(section.alerts ?? []),
    ]),
  ];
}

describe('creator education content', () => {
  it('ships every language with the same section ids and CTAs', () => {
    for (const lang of LANGS) {
      const guide = CREATOR_EDUCATION[lang];
      expect(guide.title.trim().length).toBeGreaterThan(3);
      expect(guide.heroTitle).toMatch(/HIMMIH TRIP/);
      expect(guide.seoDescription.trim().length).toBeGreaterThan(40);
      expect(guide.seoDescription).not.toContain('**');
      expect(guide.intro.trim().length).toBeGreaterThan(40);
      expect(guide.searchPlaceholder.trim().length).toBeGreaterThan(3);
      expect(guide.filterThemes.trim().length).toBeGreaterThan(3);
      expect(guide.sections.map((s) => s.id)).toEqual([...CREATOR_EDUCATION_SECTION_IDS]);
      for (const section of guide.sections) {
        expect(section.heading.trim().length).toBeGreaterThan(2);
        expect(section.quote.trim().length).toBeGreaterThan(10);
        expect(section.paragraphs.length).toBeGreaterThanOrEqual(3);
        expect((section.items?.length ?? 0) >= 3).toBe(true);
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

  it('covers comments, article recommendations, mentoring, rules, Panfilo, Business and Ads', () => {
    for (const id of ['engagement', 'article_recs', 'mentoring', 'rules', 'panfilo', 'business', 'ads'] as const) {
      expect(CREATOR_EDUCATION_SECTION_IDS).toContain(id);
    }
  });

  it('teaches article Yes/No recommendations and rating gates in every language', () => {
    for (const lang of LANGS) {
      const section = CREATOR_EDUCATION[lang].sections.find((s) => s.id === 'article_recs');
      const blob = plainText(`${section?.paragraphs.join(' ') ?? ''} ${section?.items?.join(' ') ?? ''}`).toLowerCase();
      expect(
        /recomen|recommend|recommand|pendekeza/.test(blob),
        `${lang} article_recs must talk about recommendations`,
      ).toBe(true);
      expect(
        /avalia|rating|avis|valoraci|tathmini/.test(blob),
        `${lang} article_recs must mention client ratings restricting boost`,
      ).toBe(true);
    }
  });

  it('does not ship a HIMMIH TRIP kicker field', () => {
    for (const lang of LANGS) {
      expect('kicker' in CREATOR_EDUCATION[lang]).toBe(false);
    }
  });

  it('stresses comment replies for engagement in every language', () => {
    for (const lang of LANGS) {
      const engagement = CREATOR_EDUCATION[lang].sections.find((s) => s.id === 'engagement');
      const blob = plainText(`${engagement?.paragraphs.join(' ') ?? ''} ${engagement?.items?.join(' ') ?? ''}`).toLowerCase();
      expect(
        /coment|comment|commentaire|comentario|maoni/.test(blob),
        `${lang} engagement must talk about comments`,
      ).toBe(true);
    }
  });

  it('teaches strong participation in target community chats in every language', () => {
    for (const lang of LANGS) {
      const companions = CREATOR_EDUCATION[lang].sections.find((s) => s.id === 'companions');
      const engagement = CREATOR_EDUCATION[lang].sections.find((s) => s.id === 'engagement');
      const blob = plainText([
        ...(companions?.paragraphs ?? []),
        ...(companions?.items ?? []),
        ...(engagement?.paragraphs ?? []),
        ...(engagement?.items ?? []),
      ].join(' ')).toLowerCase();
      expect(
        /chat|grupo|group|groupe|jamii|comunidad|communaut/.test(blob),
        `${lang} must advise community chat participation`,
      ).toBe(true);
      expect(
        /confian|trust|confiance|confianza|uaminifu|segura|safety|s[eé]curit|usalama/.test(blob),
        `${lang} must link chats to trust/safety`,
      ).toBe(true);
    }
  });

  it('ships red trust/legal alerts on key themes in every language', () => {
    for (const lang of LANGS) {
      for (const id of ['companions', 'engagement', 'mentoring', 'rules'] as const) {
        const section = CREATOR_EDUCATION[lang].sections.find((s) => s.id === id);
        expect(section?.alerts?.length ?? 0, `${lang} ${id} needs alerts`).toBeGreaterThanOrEqual(1);
        const blob = plainText((section?.alerts ?? []).join(' ')).toLowerCase();
        expect(
          /den[uú]nc|report|signal|ripoti|crimin|penal|jinai|krimina/.test(blob),
          `${lang} ${id} alerts must mention reports or criminal liability`,
        ).toBe(true);
        expect(
          /himmih/.test(blob),
          `${lang} ${id} alerts must state HIMMIH control`,
        ).toBe(true);
        expect(
          /receita|revenue|revenu|ingreso|mapato|trabalh|work|travail|trabaj|kazi|apoi|support|soutien|apoy/.test(blob),
          `${lang} ${id} alerts must steer toward work, support and revenue`,
        ).toBe(true);
      }
    }
  });

  it('marks key teaching words with balanced **bold** in every language', () => {
    for (const lang of LANGS) {
      const strings = guideStrings(lang);
      for (const source of strings) {
        expect(findInvalidInline(source), `${lang}: ${source.slice(0, 80)}`).toEqual([]);
      }
      const joined = strings.join('\n');
      expect(joined).toContain('**');
      expect(joined).toMatch(/\*\*Panfilo\.ai\*\*/);
    }
  });
});
