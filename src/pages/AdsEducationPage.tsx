import { useEffect } from 'react';
import { PageHeader } from '../components/ui/PageHeader';
import { ProductEducationView } from '../guide/reading/ProductEducationView';
import { ADS_EDUCATION } from '../guide/education/ads';
import type { ProductEducationLang } from '../guide/reading/types';
import { useLanguage } from '../lib/LanguageContext';
import { deliveryLanguage } from '../lib/i18n/officialLanguageFallback';
import { removeSeoStatic } from '../lib/bootSplash';
import { applyHeadSeo } from '../lib/pageHead';
import { buildAdsEducationHeadSeo } from '../lib/productEducationSeo';
import '../guide/reading/guideReading.css';
import './screenLists.css';

/**
 * Public SEO mirror of HIMMIH Ads team formação.
 * Statically prerendered as `ads-education.html`.
 * African UI locales use the delivery catalogue until a native pack ships
 * as its own lazy chunk — keeps the page light on weak networks.
 */
export function AdsEducationPage() {
  const { language } = useLanguage();
  const lang = deliveryLanguage(language) as ProductEducationLang;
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
        <PageHeader showOnMobile title={guide.title} titleAs="p" />
        <ProductEducationView guide={guide} />
      </div>
    </div>
  );
}
