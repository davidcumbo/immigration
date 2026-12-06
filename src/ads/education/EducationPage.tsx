import { useEffect } from 'react';
import { ProductEducationView } from '../../guide/reading/ProductEducationView';
import { ADS_EDUCATION } from '../../guide/education/ads';
import type { ProductEducationLang } from '../../guide/reading/types';
import { useAdsT } from '../i18n';
import { PageHeader } from '../ui';
import { useCrumb } from '../AdsManagerShell';

const LANGS = new Set<string>(['pt', 'en', 'fr', 'es', 'sw']);

/** Durable Ads team training — campaigns, creatives, spend and deposits with examples. */
export function EducationPage() {
  const { t, language } = useAdsT();
  const lang = (LANGS.has(language) ? language : 'pt') as ProductEducationLang;
  const guide = ADS_EDUCATION[lang];
  useCrumb(null);

  useEffect(() => {
    const previous = document.title;
    document.title = `${guide.title} · HIMMIH Ads`;
    const ensure = (name: string, content: string, property = false) => {
      const attr = property ? 'property' : 'name';
      let node = document.head.querySelector(`meta[${attr}="${name}"]`) as HTMLMetaElement | null;
      if (!node) {
        node = document.createElement('meta');
        node.setAttribute(attr, name);
        document.head.appendChild(node);
      }
      node.content = content;
    };
    ensure('description', guide.seoDescription);
    ensure('og:title', guide.heroTitle.replace(/\*\*/g, ''), true);
    ensure('og:description', guide.seoDescription, true);
    ensure('og:type', 'article', true);
    return () => {
      document.title = previous;
    };
  }, [guide]);

  return (
    <div className="ads-edu-page" data-testid="ads-education">
      <PageHeader title={guide.title} description={guide.seoDescription} />
      <ProductEducationView
        guide={guide}
        backTo="/help"
        backLabel={t('nav.help')}
      />
    </div>
  );
}
