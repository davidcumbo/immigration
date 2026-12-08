import { useEffect } from 'react';
import { ProductEducationView } from '../../guide/reading/ProductEducationView';
import { BUSINESS_EDUCATION } from '../../guide/education/business';
import type { ProductEducationLang } from '../../guide/reading/types';
import { useBusinessT } from '../i18n';
import { deliveryLanguage } from '../../lib/i18n/officialLanguageFallback';
import { PageHeader } from '../ui';

/** Durable organization training — same reading shell as formação de criador.
 * African UI locales use the delivery catalogue until a native pack ships
 * as its own lazy chunk — keeps the page light on weak networks. */
export function EducationPage() {
  const { t, language } = useBusinessT();
  const lang = deliveryLanguage(language) as ProductEducationLang;
  const guide = BUSINESS_EDUCATION[lang];

  useEffect(() => {
    const previous = document.title;
    document.title = `${guide.title} · HIMMIH Business`;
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
    <div className="biz-edu-page" data-testid="business-education">
      <PageHeader title={guide.title} description={guide.seoDescription} />
      <ProductEducationView
        guide={guide}
        backTo="/"
        backLabel={t('nav.overview')}
      />
    </div>
  );
}
