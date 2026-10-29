import { describe, expect, it } from 'vitest';
import { PAGE_UPDATED, PLATFORM_TEXT_UPDATED } from './dates';
import { FEATURE_IDS, FEATURE_SINCE, FEATURES_UPDATED } from './featureDates';
import { featureNews } from './features';
import { SITE_PAGES } from './index';
import { LANGS } from './types';

describe('the platform page follows its feature registry', () => {
  it('is dated by the newest feature or its last edit, whichever is newer: either moves the page, its schema date and the sitemap', () => {
    const newest = [...Object.values(FEATURE_SINCE)].sort().at(-1);
    expect(FEATURES_UPDATED).toBe(newest);
    expect(PAGE_UPDATED.platform).toBe([FEATURES_UPDATED, PLATFORM_TEXT_UPDATED].sort().at(-1));
    for (const lang of LANGS) expect(SITE_PAGES.platform[lang].updated).toBe(PAGE_UPDATED.platform);
  });

  it('lists every feature in "What\'s new", newest first, in every language', () => {
    for (const lang of LANGS) {
      const news = SITE_PAGES.platform[lang].sections.find((section) => section.id === 'news')!
        .blocks.find((block) => block.type === 'timeline');
      expect(news?.type === 'timeline' ? news.items : [], lang).toEqual(featureNews(lang));
      expect(featureNews(lang), lang).toHaveLength(FEATURE_IDS.length);
    }
    // Newest first: the first item is the newest day's.
    expect(featureNews('en')[0].year).toBe(new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${FEATURES_UPDATED}T00:00:00Z`)));
  });

  it('dates every feature with a real calendar day', () => {
    for (const id of FEATURE_IDS) {
      const day = FEATURE_SINCE[id];
      expect(day, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10), id).toBe(day);
    }
  });
});
