import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, Building2, ChevronRight, ExternalLink, MapPin, ShoppingBag, ThumbsUp, UserPlus, UserCheck, type LucideIcon } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { cn } from '../lib/utils';
import { safeExternalHref } from '../lib/safeUrl';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState, UiSectionLabel } from '../components/ui/Surface';
import { Skeleton } from '../components/ui/Skeleton';
import { FilterDialog, filterSelectClassName } from '../components/ui/PageFilters';
import { DirectoryFooter } from '../components/ui/DirectoryFooter';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { MarketProductCard } from '../components/market/MarketProductCard';
import { useMarketSaving } from '../components/market/marketControls';
import { useMarketText } from '../components/market/MarketListingFacts';
import { useGoBack } from '../hooks/useGoBack';
import { useDebouncedValue } from '../hooks/useDirectoryList';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { INFINITE_QUERY_MAX_PAGES } from '../lib/queryPolicy';
import { MARKET_CATEGORIES, MARKET_FALLBACK_IMAGE, stripLeadingEmoji } from '../lib/marketListing';
import { freshAccessToken } from '../lib/freshAccessToken';
import { OrganizationPageError, fetchOrganizationPage, type OrganizationPage as OrganizationPageData } from '../lib/organizationPage';
import { followOrganization, unfollowOrganization } from '../lib/organizationAccompany';
import { SEARCH_MAX_QUERY_LENGTH } from '../lib/searchClient';
import '../components/market/market.css';
import '../components/organization/organization.css';
import { mediaSrc } from '../lib/platform';
import { prefersReducedMotion } from '../lib/reduceMotion';

/** An icon on its tinted disc, with the inside of the icon in the page's own colour (organization.css). */
function FactIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="org-fact-icon" aria-hidden="true">
      <Icon className="org-fact-fill" strokeWidth={4} />
      <Icon />
    </span>
  );
}

/** Two letters for a logo the organization has not uploaded yet. */
function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => Array.from(word)[0] ?? '').join('').toUpperCase();
}

/**
 * An organization's page on HIMMIH, drawn after a shop front's page (owner, 2026-10-10: "a organização
 * deve ser clicável e abrir a página da organização onde mostra tudo", "abra assim", then measured
 * against his screenshots): the cover to the very top with Back, the group-topic search lupa and the
 * filters over it (owner, 2026-12-06: cart leaves the bar — platform lupa rule), the round logo on its
 * lower edge, the name with a round "about" button, three facts, then the products as tiles four across.
 * The categories are a filter in the bar, not a section. Jobs and "Sobre" come below. Everything arrives
 * through the Worker (GET /api/org/page).
 *
 * "Ver mais" (owner, 2026-10-10: "se for ao descer, ponha ver mais") appears under the tiles only when the
 * organization has more products than one page of 24 — the list does not load by itself as it is scrolled.
 * Pages are bounded like every directory (INFINITE_QUERY_MAX_PAGES.directory); past that the visitor searches or filters.
 */
export function OrganizationPage() {
  const { t } = useLanguage();
  const { session } = useAuth();
  const text = useMarketText();
  const queryClient = useQueryClient();
  const { id: organizationId = '' } = useParams<{ id: string }>();
  const goBack = useGoBack('/market', { replace: true });
  const saving = useMarketSaving();

  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const term = useDebouncedValue(searchQuery.trim(), 300);
  const [category, setCategory] = useState<string | null>(null);
  const [accompanyBusy, setAccompanyBusy] = useState(false);
  const [accompanyOn, setAccompanyOn] = useState<boolean | null>(null);
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const aboutBlock = useRef<HTMLDivElement>(null);

  const page = useInfiniteQuery({
    ...publicContentQueryOptions(),
    queryKey: [...queryKeys.market.list(), 'organization', organizationId, term, category],
    initialPageParam: 0,
    // The live token (lib/freshAccessToken.ts), not React state's copy, which is expired after a resume.
    queryFn: async ({ pageParam }) => {
      const token = await freshAccessToken();
      if (!token) throw new OrganizationPageError(401);
      return fetchOrganizationPage(organizationId, { query: term, category, offset: pageParam }, token, MARKET_FALLBACK_IMAGE);
    },
    getNextPageParam: (last: OrganizationPageData, _pages: OrganizationPageData[], offset: number) => (last.hasMore ? offset + last.products.length : undefined),
    maxPages: INFINITE_QUERY_MAX_PAGES.directory,
    // No prior-page placeholder: switching organizations must not flash the
    // previous org's product grid while the next page loads.
    retry: (failures, error) => !(error instanceof OrganizationPageError && error.status < 500) && failures < 2,
    enabled: Boolean(organizationId && session),
  });

  // The bar floats over the cover and names the organization only once its large name has gone under it.
  const nameRow = useRef<HTMLDivElement>(null);
  const [nameUnderBar, setNameUnderBar] = useState(false);
  const loaded = Boolean(page.data);
  useEffect(() => {
    const target = nameRow.current;
    if (!target || typeof IntersectionObserver === 'undefined') return undefined;
    const under = Math.round(document.querySelector<HTMLElement>('header.ui-bar.org-bar')?.offsetHeight ?? 58);
    const observer = new IntersectionObserver(
      ([entry]) => setNameUnderBar(!entry.isIntersecting && entry.boundingClientRect.top < under),
      { rootMargin: `-${under}px 0px 0px 0px` },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [loaded]);

  const first = page.data?.pages[0] ?? null;
  const products = (page.data?.pages ?? []).flatMap((entry) => entry.products);

  useEffect(() => {
    if (!first || first.viewerIsMember) {
      setAccompanyOn(null);
      return;
    }
    setAccompanyOn(first.viewerAccompanying);
  }, [first?.organization.id, first?.viewerAccompanying, first?.viewerIsMember]);
  // Never past the page cap: the query drops its oldest page then, which would move the list under the reader's finger.
  const canLoadMore = Boolean(page.hasNextPage) && (page.data?.pages.length ?? 0) < INFINITE_QUERY_MAX_PAGES.directory;
  const barClassName = cn('market-bar org-bar', !nameUnderBar && 'org-bar--quiet');
  const searchLabel = first
    ? t('orgSearchPlaceholder').replace('{name}', first.organization.name)
    : t('marketSearchPlaceholder');
  const headerSearch = first?.shopOpen
    ? {
        open: showSearch,
        value: searchQuery,
        onValueChange: (next: string) => setSearchQuery(next.slice(0, SEARCH_MAX_QUERY_LENGTH)),
        onOpenChange: (open: boolean) => {
          setShowSearch(open);
          if (!open) {
            setSearchQuery('');
            resultsHeading.current?.focus({ preventScroll: true });
          }
        },
        onSubmit: () => resultsHeading.current?.focus({ preventScroll: true }),
        placeholder: searchLabel,
        label: searchLabel,
        closeLabel: t('close') || 'Close',
        submitLabel: t('search') || 'Search',
      }
    : undefined;

  if (!first) {
    const status = page.error instanceof OrganizationPageError ? page.error.status : null;
    return (
      <div className="ui-shell ui-shell--wide org-page">
        <PageHeader className={barClassName} onBack={goBack} title="" />
        {page.isError ? (
          <UiEmptyState
            icon={<Building2 size={26} />}
            title={status === 404 ? t('orgNotFound') : t('orgLoadError')}
            action={status === 404 ? undefined : <button type="button" className="ui-pill ui-pill--keep-label" onClick={() => void page.refetch()}>{t('retry') || 'Tentar novamente'}</button>}
          />
        ) : (
          <div aria-busy="true">
            <div className="org-cover animate-pulse" />
            <div className="org-head">
              <div className="org-logo animate-pulse" />
              <div className="org-name-row"><Skeleton className="h-8 w-2/3" /></div>
            </div>
            <ul className="org-facts" aria-hidden="true">
              {[0, 1, 2].map((index) => (
                <li key={index}>
                  <Skeleton className="size-8 rounded-full" />
                  <Skeleton className="h-3.5 w-16" />
                </li>
              ))}
            </ul>
            <div className="market-grid market-grid--tiles" aria-hidden="true">
              {Array.from({ length: 8 }, (_, index) => (
                <div key={index} className="market-cell market-cell--tile">
                  <div className="market-cell-media animate-pulse" />
                  <Skeleton className="mx-auto h-3 w-4/5" />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const org = first.organization;
  const place = [org.city, text.country(org.countryCode)].filter(Boolean).join(', ');
  const kind = org.orgType ? t(`orgType${org.orgType}`) : '';
  const hasAbout = Boolean(org.description || kind || org.industry || org.websiteUrl);
  const categoryOptions = first.categories
    .map((entry) => ({ id: entry.id, label: stripLeadingEmoji(t(MARKET_CATEGORIES.find((candidate) => candidate.id === entry.id)?.labelKey ?? '')) }))
    .filter((option) => option.label);
  const selectedLabel = categoryOptions.find((option) => option.id === category)?.label ?? '';
  const filtering = Boolean(term || category);
  const updating = page.isPlaceholderData && !page.isError;

  const showAbout = () => {
    const calm = prefersReducedMotion();
    aboutBlock.current?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
  };

  const toggleAccompany = async () => {
    if (!organizationId || accompanyBusy || accompanyOn === null || first.viewerIsMember) return;
    const next = !accompanyOn;
    setAccompanyBusy(true);
    setAccompanyOn(next);
    try {
      if (next) await followOrganization(organizationId);
      else await unfollowOrganization(organizationId);
      void queryClient.invalidateQueries({ queryKey: [...queryKeys.market.list(), 'organization', organizationId] });
    } catch {
      setAccompanyOn(!next);
    } finally {
      setAccompanyBusy(false);
    }
  };

  return (
    <div className="ui-shell ui-shell--wide org-page">
      <PageHeader className={barClassName} onBack={goBack} title={org.name} search={headerSearch} />
      {/* Categories this organization sells in: filter in the bar beside the lupa. */}
      {first.shopOpen && categoryOptions.length > 1 && (
        <FilterDialog title={t('filters')} triggerLabel={t('filters')}>
          <select
            value={category ?? ''}
            onChange={(event) => setCategory(categoryOptions.some((option) => option.id === event.target.value) ? event.target.value : null)}
            className={filterSelectClassName}
            aria-label={t('category')}
          >
            <option value="">{t('allCategories')}</option>
            {categoryOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </FilterDialog>
      )}

      <div className="org-cover">
        {org.coverUrl && <img src={mediaSrc(org.coverUrl)} alt="" decoding="async" />}
      </div>
      <div className="org-head">
        <div className="org-logo" aria-hidden="true">
          {org.logoUrl ? <img src={mediaSrc(org.logoUrl)} alt="" decoding="async" /> : <span>{initials(org.name)}</span>}
        </div>
        <div ref={nameRow} className="org-name-row">
          {/* The bar's h1 carries the name for assistive technology; this is its large, visible form. */}
          <p className="org-name" aria-hidden="true">{org.name}</p>
          {org.verified && <VerifiedBadge size={22} label={t('marketVerifiedOrg')} />}
          {hasAbout && (
            <button type="button" className="org-info" aria-label={t('about')} onClick={showAbout}>
              <ChevronRight size={16} strokeWidth={2.75} aria-hidden="true" />
            </button>
          )}
        </div>
        {accompanyOn !== null && !first.viewerIsMember && (
          <button
            type="button"
            className={cn('org-accompany', accompanyOn && 'org-accompany--on')}
            aria-pressed={accompanyOn}
            aria-busy={accompanyBusy || undefined}
            disabled={accompanyBusy}
            onClick={() => void toggleAccompany()}
          >
            {accompanyOn
              ? <UserCheck className="h-4 w-4" aria-hidden="true" />
              : <UserPlus className="h-4 w-4" aria-hidden="true" />}
            <span>{accompanyOn ? t('orgStopAccompanying') : t('orgAccompany')}</span>
          </button>
        )}
      </div>

      <ul className="org-facts">
        <li>
          <FactIcon icon={ThumbsUp} />
          <span className="org-fact-value">{t('hubNoReviewsYet')}</span>
        </li>
        <li>
          <FactIcon icon={ShoppingBag} />
          <span className="org-fact-value">{text.sales(first.stats.sales)}</span>
        </li>
        <li>
          <FactIcon icon={MapPin} />
          <span className="org-fact-value">{place || '—'}</span>
        </li>
      </ul>

      {first.shopOpen && (
        <>
          <h2 ref={resultsHeading} tabIndex={-1} className="sr-only market-results-label">{term ? t('marketResults') : selectedLabel || t('orgProducts')}</h2>
          {products.length === 0 && !updating ? (
            <p className="org-empty">{filtering ? t('noProductFound') : t('orgNoProductsYet')}</p>
          ) : (
            <div className={cn('market-grid market-grid--tiles transition-opacity', updating && 'opacity-60')} aria-busy={updating}>
              {products.map((item) => (
                <MarketProductCard
                  key={item.id}
                  tile
                  item={item}
                  isOwn={item.isMine}
                  saved={saving.savedIds.has(item.id)}
                  canSave={saving.canSave}
                  saving={saving.pendingId === item.id}
                  onToggleSave={(target, source) => void saving.toggleSaved(target, source)}
                />
              ))}
            </div>
          )}
          <div className="org-more">
            <DirectoryFooter
              isLoading={false}
              isError={page.isError}
              hasMore={canLoadMore}
              isFetchingMore={page.isFetchingNextPage}
              loadMore={() => void page.fetchNextPage()}
              retry={() => void (page.isFetchNextPageError ? page.fetchNextPage() : page.refetch())}
            />
          </div>
        </>
      )}

      {first.jobs.length > 0 && (
        <>
          <UiSectionLabel>{t('orgOpenJobs')}</UiSectionLabel>
          <section className="ui-card">
            {first.jobs.map((job) => (
              <Link key={job.id} to={`/jobs/${job.id}`} className="ui-row ui-row--media market-org-row">
                <span className="ui-row-thumb ui-row-thumb--round"><Briefcase size={18} /></span>
                <div className="min-w-0">
                  <p className="ui-row-title truncate">{job.title}</p>
                  <p className="ui-row-desc">
                    {[job.workplace ? t(`talentWorkplace${job.workplace}`) : '', [job.city, text.country(job.countryCode)].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
              </Link>
            ))}
          </section>
        </>
      )}

      {hasAbout && (
        <div ref={aboutBlock} className="org-about-block">
          <UiSectionLabel>{t('about')}</UiSectionLabel>
          <section className="ui-card ui-card--padded org-about">
            {(kind || org.industry) && <p className="ui-row-desc">{[kind, org.industry].filter(Boolean).join(' · ')}</p>}
            {org.description && <p className="org-description">{org.description}</p>}
            {org.websiteUrl && (
              <a href={safeExternalHref(org.websiteUrl)} target="_blank" rel="noopener noreferrer nofollow" className="org-website">
                <ExternalLink size={16} aria-hidden="true" />
                {t('visitWebsite')}
              </a>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export default OrganizationPage;
