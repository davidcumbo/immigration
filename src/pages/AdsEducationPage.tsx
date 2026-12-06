import { useEffect } from 'react';
import { PageHeader } from '../components/ui/PageHeader';
import { ProductEducationView } from '../guide/reading/ProductEducationView';
import { ADS_EDUCATION } from '../guide/education/ads';
import type { ProductEducationLang } from '../guide/reading/types';
import { useLanguage } from '../lib/LanguageContext';
import { removeSeoStatic } from '../lib/bootSplash';
import { applyHeadSeo } from '../lib/pageHead';
import { buildAdsEducationHeadSeo } from '../lib/productEducationSeo';
import '../guide/reading/guideReading.css';
import './screenLists.css';

const LANGS = new Set<string>(['pt', 'en', 'fr', 'es', 'sw']);

/**
 * Public SEO mirror of HIMMIH Ads team formação.
 * Statically prerendered as `ads-education.html`.
 */
export function AdsEducationPage() {
  const { language } = useLanguage();
  const lang = LANGS.has(language) ? (language as ProductEducationLang) : 'pt';
  const guide = ADS_EDUCATION[lang];

  useEffect(() => {
    applyHeadSeo(buildAdsEducationHeadSeo(lang));
    const frame = requestAnimationFrame(() => requestAnimationFrame(removeSeoStatic));
    return () => {
      cancelAnimationFrame(frame);
      applyHeadSeo(null);
    };
  }, [lang]);

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell screen-list pb-16">
        <PageHeader title={guide.title} description={guide.seoDescription} />
        <ProductEducationView guide={guide} />
      </div>
    </div>
  );
}
