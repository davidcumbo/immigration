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
      // Pill labels are plain text — ** marks would show as asterisks on the button.
      for (const cta of [guide.ctaPanfilo, guide.ctaBusiness, guide.ctaAds, guide.ctaServices, guide.ctaSchedule]) {
        expect(cta, lang).not.toContain('**');
      }
      for (const chrome of [guide.filterThemes, guide.filterAll, guide.themeLabel, guide.searchPlaceholder, guide.emptySearch, guide.title]) {
        expect(chrome, lang).not.toContain('**');
      }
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

  it('covers comments, article recommendations, external videos, mentoring, rules, Panfilo, Business and Ads', () => {
    for (const id of ['engagement', 'article_recs', 'external_videos', 'mentoring', 'rules', 'panfilo', 'business', 'ads'] as const) {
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

  it('teaches the real YouTube publish flow, dual-platform growth and views from HIMMIH TRIP', () => {
    for (const lang of LANGS) {
      const section = CREATOR_EDUCATION[lang].sections.find((s) => s.id === 'external_videos');
      const intro = plainText(CREATOR_EDUCATION[lang].intro).toLowerCase();
      const blob = plainText([
        section?.heading ?? '',
        section?.quote ?? '',
        ...(section?.paragraphs ?? []),
        ...(section?.items ?? []),
      ].join(' ')).toLowerCase();
      expect(/youtube/.test(intro), `${lang} intro must mention YouTube`).toBe(true);
      expect(/youtube/.test(blob), `${lang} external_videos must name YouTube`).toBe(true);
      expect(
        /link|enlace|lien|kiungo/.test(blob),
        `${lang} external_videos must teach publishing by link (not a file upload)`,
      ).toBe(true);
      expect(
        /hashtag|frase de direção|route phrase|frase de dirección|phrase de direction|sentensi ya mwelekeo/.test(blob),
        `${lang} external_videos must require hashtags and route phrase`,
      ).toBe(true);
      expect(
        /não pode ser editada|cannot be edited|no puede editarse|ne peut pas être modifiée|haliwezi kuhaririwa/.test(blob),
        `${lang} external_videos must warn video posts are not editable`,
      ).toBe(true);
      expect(
        /duas plataformas|two platforms|deux plateformes|dos plataformas|majukwaa mawili/.test(blob),
        `${lang} external_videos must teach dual-platform growth`,
      ).toBe(true);
      expect(
        /diferencial|differentiator|différentiel|tofauti/.test(blob),
        `${lang} external_videos must state the HIMMIH TRIP differentiator`,
      ).toBe(true);
      expect(
        /visualiza|views|vues|mitazamo/.test(blob),
        `${lang} external_videos must teach YouTube views from HIMMIH TRIP`,
      ).toBe(true);
      expect(
        /ganhos|earnings|gains|ganancias|mapato/.test(blob),
        `${lang} external_videos must mention earnings`,
      ).toBe(true);
      expect(
        /melhor lugar|best place|meilleur endroit|mejor lugar|sehemu bora/.test(blob),
        `${lang} external_videos must say HIMMIH TRIP is the best place to grow`,
      ).toBe(true);
      expect(
        /criatividade|creativity|créativité|creatividad|ubunifu/.test(blob),
        `${lang} external_videos must celebrate creativity`,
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
