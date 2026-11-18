import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { SitePageView } from '../components/legal/SitePageView';
import '../components/legal/legal.css';
import { getSitePage } from '../content/legal';
import { sellerLawLine, sellerOperatorLine, type PublicSeller } from '../content/legal/sellerCopy';
import type { SiteSlug } from '../content/legal/types';
import { readLegalSeller } from '../lib/legalSellerClient';
import { useAuth } from '../lib/AuthContext';
import { removeSeoStatic } from '../lib/bootSplash';
import { useLanguage } from '../lib/LanguageContext';

/**
 * The route behind /about, /terms, /privacy, /cookies and /accessibility. The words live in
 * src/content/legal (five languages, one model); the head — title, canonical, share card, structured
 * data — is applied by usePageTitle in App.tsx; and scripts/prerender-static-pages.ts writes the same
 * article into dist/<page>.html at build time so search engines read it without running JavaScript.
 *
 * The bar's title is a paragraph, not an H1: the article carries the page's one H1.
 */
export function SitePageRoute({ slug }: { slug: SiteSlug }) {
  const { hash } = useLocation();
  const { language } = useLanguage();
  const { session } = useAuth();
  const page = getSitePage(slug, language);
  const [seller, setSeller] = useState<PublicSeller | null>(null);

  useEffect(() => {
    if (slug !== 'terms' && slug !== 'privacy') return;
    let cancel = false;
    readLegalSeller()
      .then((row) => { if (!cancel) setSeller(row); })
      .catch(() => { if (!cancel) setSeller(null); });
    return () => { cancel = true; };
  }, [slug]);

  const sellerLines = seller ? {
    operator: sellerOperatorLine(page.lang, seller),
    law: slug === 'terms' ? sellerLawLine(page.lang, seller) : null,
  } : null;

  // The page was opened as a static file (dist/<page>.html): its article stays up until this real
  // page has painted — two frames — and only then goes.
  useEffect(() => {
    const frame = requestAnimationFrame(() => requestAnimationFrame(removeSeoStatic));
    return () => cancelAnimationFrame(frame);
  }, []);

  // A link such as /privacy#sharing: bring that section into view once the page has drawn it.
  useEffect(() => {
    if (!hash) return;
    let id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch { /* keep the raw fragment */ }
    document.getElementById(id)?.scrollIntoView();
  }, [hash, page]);

  return (
    <div className="px-4 sm:px-6 lg:px-8">
      <PageHeader titleAs="p" backTo="/" title={page.nav} />
      <div className="lp-route">
        <SitePageView page={page} year={new Date().getFullYear()} interactive showSignUp={!session} seller={sellerLines} />
      </div>
    </div>
  );
}
