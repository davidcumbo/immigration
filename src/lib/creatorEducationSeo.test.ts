import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CREATOR_EDUCATION } from '../content/creatorEducation';
import {
  CREATOR_EDUCATION_PATH,
  CREATOR_EDUCATION_UPDATED,
  buildCreatorEducationHeadSeo,
  buildCreatorEducationStaticPage,
} from './creatorEducationSeo';

const INDEX_SHELL = `<!DOCTYPE html>
<html lang="pt">
  <head>
    <meta charset="UTF-8" />
    <title>HIMMIH TRIP — home</title>
    <meta name="description" content="Home description." />
    <link rel="canonical" href="https://immitrip.com/" />
    <meta property="og:title" content="Home" />
    <meta property="og:description" content="Home description." />
    <meta property="og:image" content="https://immitrip.com/og/himmih.png" />
    <meta property="og:url" content="https://immitrip.com/" />
    <meta property="og:locale" content="pt_PT" />
    <meta name="twitter:title" content="Home" />
    <meta name="twitter:description" content="Home description." />
    <meta name="twitter:image" content="https://immitrip.com/og/himmih.png" />
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

describe('creator education SEO', () => {
  it('builds a distinct head for /creator-education', () => {
    const seo = buildCreatorEducationHeadSeo('pt', CREATOR_EDUCATION.pt);
    expect(seo.canonical).toBe(`https://immitrip.com${CREATOR_EDUCATION_PATH}`);
    expect(seo.title).toContain('CRIADORES DA HIMMIH TRIP');
    expect(seo.description.length).toBeGreaterThan(40);
    expect(seo.description).not.toContain('**');
    expect(seo.jsonLd['@graph']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ '@type': 'WebPage' }),
        expect.objectContaining({ '@type': 'LearningResource' }),
      ]),
    );
    expect(CREATOR_EDUCATION_UPDATED).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('prerenders HTML with H1, bold without raw asterisks, and SEO layer', () => {
    const html = buildCreatorEducationStaticPage(INDEX_SHELL, CREATOR_EDUCATION.pt);
    expect(html).toContain('data-seo-page');
    expect(html).toContain('id="seo-static"');
    expect(html).toContain('<h1>');
    expect(html).toContain('Formação para CRIADORES DA HIMMIH TRIP');
    expect(html).toContain('<strong>');
    expect(html).not.toMatch(/Guia prático[^<]*\*\*/);
    expect(html).toContain('application/ld+json');
    expect(html).toContain(`href="https://immitrip.com${CREATOR_EDUCATION_PATH}"`);
  });

  it('wires the page to GuideInline for the intro and a single H1 hero', () => {
    const page = readFileSync(new URL('../pages/CreatorEducationPage.tsx', import.meta.url), 'utf8');
    expect(page).toContain('guide-hero');
    expect(page).toContain('guide.heroTitle');
    expect(page).toContain('<GuideInline source={guide.intro}');
    expect(page).toContain('titleAs="p"');
    expect(page).toContain('buildCreatorEducationHeadSeo');
  });
});
