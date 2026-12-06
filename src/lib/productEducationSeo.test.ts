import { describe, expect, it } from 'vitest';
import {
  ADS_EDUCATION_PATH,
  ADS_EDUCATION_UPDATED,
  BUSINESS_EDUCATION_PATH,
  BUSINESS_EDUCATION_UPDATED,
  buildAdsEducationHeadSeo,
  buildAdsEducationStaticPage,
  buildBusinessEducationHeadSeo,
  buildBusinessEducationStaticPage,
} from './productEducationSeo';

const INDEX_SHELL = `<!DOCTYPE html>
<html lang="pt">
  <head>
    <meta charset="UTF-8" />
    <title>HIMMIH</title>
    <meta name="description" content="base" />
    <link rel="canonical" href="https://immitrip.com/" />
    <meta property="og:title" content="base" />
    <meta property="og:description" content="base" />
    <meta property="og:image" content="https://immitrip.com/og.png" />
    <meta property="og:url" content="https://immitrip.com/" />
    <meta property="og:locale" content="pt_PT" />
    <meta name="twitter:title" content="base" />
    <meta name="twitter:description" content="base" />
    <meta name="twitter:image" content="https://immitrip.com/og.png" />
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

describe('product education SEO', () => {
  it('builds a distinct head for /business-education', () => {
    const seo = buildBusinessEducationHeadSeo('pt');
    expect(seo.canonical).toBe(`https://immitrip.com${BUSINESS_EDUCATION_PATH}`);
    expect(seo.title).toMatch(/HIMMIH Business/i);
    expect(seo.description.length).toBeGreaterThan(40);
    expect(seo.description).not.toContain('**');
    expect(JSON.stringify(seo.jsonLd)).toContain('LearningResource');
    expect(BUSINESS_EDUCATION_UPDATED).toBe('2026-12-06');
  });

  it('builds a distinct head for /ads-education', () => {
    const seo = buildAdsEducationHeadSeo('pt');
    expect(seo.canonical).toBe(`https://immitrip.com${ADS_EDUCATION_PATH}`);
    expect(seo.title).toMatch(/HIMMIH Ads/i);
    expect(seo.description.length).toBeGreaterThan(40);
    expect(seo.description).not.toContain('**');
    expect(JSON.stringify(seo.jsonLd)).toContain('LearningResource');
    expect(ADS_EDUCATION_UPDATED).toBe('2026-12-06');
  });

  it('prerenders full articles for crawlers', () => {
    const business = buildBusinessEducationStaticPage(INDEX_SHELL);
    expect(business).toContain('id="seo-static"');
    expect(business).toContain('Panfilo.ai');
    expect(business).toContain('LearningResource');
    expect(business).toContain(BUSINESS_EDUCATION_PATH);

    const ads = buildAdsEducationStaticPage(INDEX_SHELL);
    expect(ads).toContain('id="seo-static"');
    expect(ads).toMatch(/CPM|CPC|dep[oó]sit/i);
    expect(ads).toContain(ADS_EDUCATION_PATH);
  });
});
