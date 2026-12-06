import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterDialog, filterSelectClassName } from '../components/ui/PageFilters';
import { GuideZoom, textScaleChosen } from '../components/guideReading/GuideZoom';
import { SitePageView } from '../components/legal/SitePageView';
import '../components/legal/legal.css';
import '../components/guideReading/guideReading.css';
import '../components/settings/settings.css';
import './screenLists.css';
import { getSitePage } from '../content/legal';
import { sellerLawLine, sellerOperatorLine, type PublicSeller } from '../content/legal/sellerCopy';
import { plainText } from '../content/legal/inline';
import { blockTexts } from '../content/legal/text';
import { LEGAL_UI } from '../content/legal/ui';
import type { Section, SiteSlug } from '../content/legal/types';
import { readLegalSeller } from '../lib/legalSellerClient';
import { useAuth } from '../lib/AuthContext';
import { removeSeoStatic } from '../lib/bootSplash';
import { useLanguage } from '../lib/LanguageContext';
import { subscribeVisionPreferences } from '../lib/visionPreferences';

function sectionBlob(section: Section): string {
  return plainText([
    section.heading,
    ...section.blocks.flatMap(blockTexts),
  ].join('\n')).toLocaleLowerCase();
}

/**
 * The route behind /about, /terms, /privacy, /cookies and /accessibility. The words live in
 * src/content/legal (five languages, one model); the head — title, canonical, share card, structured
 * data — is applied by usePageTitle in App.tsx; and scripts/prerender-static-pages.ts writes the same
 * article into dist/<page>.html at build time so search engines read it without running JavaScript.
 *
 * Browser chrome matches formação: header search, section filter, reading zoom.
 * The bar's title is a paragraph, not an H1: the article carries the page's one H1.
 */
export function SitePageRoute({ slug }: { slug: SiteSlug }) {
  const { hash } = useLocation();
  const { language, t } = useLanguage();
  const { session } = useAuth();
  const page = getSitePage(slug, language);
  const ui = LEGAL_UI[page.lang];
  const [seller, setSeller] = useState<PublicSeller | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLocaleLowerCase());
  const [themeFilter, setThemeFilter] = useState('all');
  const [scale, setScale] = useState(textScaleChosen);

  useEffect(() => subscribeVisionPreferences(() => setScale(textScaleChosen())), []);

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
    setThemeFilter(id);
    document.getElementById(id)?.scrollIntoView();
  }, [hash, page]);

  const visibleSectionIds = useMemo(() => {
    return page.sections
      .filter((section) => {
        if (themeFilter !== 'all' && section.id !== themeFilter) return false;
        if (!query) return true;
        return sectionBlob(section).includes(query);
      })
      .map((section) => section.id);
  }, [page.sections, query, themeFilter]);

  const jumpTo = (id: string) => {
    if (id === 'all') return;
    setThemeFilter(id);
    requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      <div className="ui-shell settings-shell screen-list pb-16">
        <PageHeader
          showOnMobile
          titleAs="p"
          backTo="/"
          title={page.nav}
          search={{
            open: searchOpen,
            value: search,
            onValueChange: setSearch,
            onOpenChange: (open) => {
              setSearchOpen(open);
              if (!open) setSearch('');
            },
            placeholder: ui.searchPlaceholder,
            label: ui.searchPlaceholder,
            closeLabel: t('close') || 'Close',
          }}
        />
        <FilterDialog title={t('filters')} triggerLabel={t('filters')}>
          <label className="grid gap-1.5">
            <span className="text-xs font-bold text-muted-foreground">{ui.filterSections}</span>
            <select
              aria-label={ui.filterSections}
              value={themeFilter}
              className={filterSelectClassName}
              onChange={(event) => {
                const next = event.target.value;
                setThemeFilter(next);
                if (next !== 'all') jumpTo(next);
              }}
            >
              <option value="all">{ui.filterAll}</option>
              {page.sections.map((section, index) => (
                <option key={section.id} value={section.id}>
                  {String(index + 1).padStart(2, '0')} · {plainText(section.heading)}
                </option>
              ))}
            </select>
          </label>
        </FilterDialog>

        <div className="ui-list-page">
          <GuideZoom scale={scale} onScaleChange={setScale} label={t('a11yTextSize')} />
          <SitePageView
            page={page}
            year={new Date().getFullYear()}
            interactive
            guideReading
            visibleSectionIds={visibleSectionIds}
            showSignUp={!session}
            seller={sellerLines}
          />
        </div>
      </div>
    </div>
  );
}
