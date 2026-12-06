import { useEffect } from 'react';
import { PageHeader } from '../components/ui/PageHeader';
import { ProductEducationView } from '../guide/reading/ProductEducationView';
import { BUSINESS_EDUCATION } from '../guide/education/business';
import type { ProductEducationLang } from '../guide/reading/types';
import { useLanguage } from '../lib/LanguageContext';
import { removeSeoStatic } from '../lib/bootSplash';
import { applyHeadSeo } from '../lib/pageHead';
import { buildBusinessEducationHeadSeo } from '../lib/productEducationSeo';
import '../guide/reading/guideReading.css';
import './screenLists.css';

const LANGS = new Set<string>(['pt', 'en', 'fr', 'es', 'sw']);

/**
 * Public SEO mirror of HIMMIH Business organização formação.
 * Statically prerendered as `business-education.html`.
 */
export function BusinessEducationPage() {
  const { language } = useLanguage();
  const lang = LANGS.has(language) ? (language as ProductEducationLang) : 'pt';
  const guide = BUSINESS_EDUCATION[lang];

  useEffect(() => {
    applyHeadSeo(buildBusinessEducationHeadSeo(lang));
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
