import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search as SearchIcon, Users, Briefcase, ArrowRight, FileText, GraduationCap, Home, User,
  MapPin, ShoppingBag, Calendar, Globe, Video, HeartHandshake, Newspaper, Compass, Loader2,
  AlertTriangle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';
import { Avatar } from '../components/Avatar';
import { AccompanyButton } from '../components/AccompanyButton';
import { SearchResultSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { recordRecEvent, recordSearch } from '../lib/recommendations/signals';
import type { RecEntityKind } from '../lib/recommendations/types';
import {
  SEARCH_MIN_QUERY_LENGTH,
  runSearch,
  type SearchEntityType,
  type SearchGroup,
  type SearchResult,
} from '../lib/searchClient';

/**
 * Unified search.
 *
 * This page used to issue TEN parallel `supabase.from(...).select('*')` queries per search,
 * each carrying an `.or()` chain of dozens of ILIKE patterns, then sort the union in the
 * browser. It now makes ONE authenticated request to `/api/search`, which makes exactly
 * ONE database round trip regardless of how many results come back.
 *
 * The consequence for this file is that it no longer holds raw database rows. Results
 * arrive already authorized, already ranked and already reduced to a safe projection, so
 * there is nothing here to accidentally render that the viewer should not see — no status
 * columns, no owner ids, no contact details, no moderation fields.
 */

interface CategoryTab {
  id: string;
  labelKey: string;
  types?: readonly SearchEntityType[];
}

/**
 * Tabs map to REGISTRY TYPES, not to tables. Selecting one narrows the server-side type
 * filter, which narrows retrieval — it is not a client-side filter over an already-fetched
 * superset, because fetching a superset to throw most of it away is the thing this rewrite
 * removed.
 */
const CATEGORY_TABS: readonly CategoryTab[] = [
  { id: 'all', labelKey: 'all' },
  { id: 'people', labelKey: 'people', types: ['profile', 'business'] },
  { id: 'communities', labelKey: 'communities', types: ['community_group'] },
  { id: 'jobs', labelKey: 'jobs', types: ['job'] },
  { id: 'housing', labelKey: 'accommodations', types: ['accommodation'] },
  { id: 'market', labelKey: 'market', types: ['market_item', 'service'] },
  { id: 'events', labelKey: 'events', types: ['event'] },
  { id: 'education', labelKey: 'education', types: ['scholarship'] },
  { id: 'content', labelKey: 'posts', types: ['post', 'short', 'blog_post', 'turismo_journey'] },
  { id: 'help', labelKey: 'help', types: ['help_request'] },
];

const GROUP_LABEL_KEYS: Record<SearchGroup, string> = {
  people: 'people',
  communities: 'communities',
  opportunities: 'jobs',
  commerce: 'market',
  places: 'destination',
  content: 'posts',
  help: 'help',
};

const TYPE_LABEL_KEYS: Record<SearchEntityType, string> = {
  profile: 'person',
  business: 'business',
  community_group: 'community',
  job: 'job',
  service: 'service',
  accommodation: 'accommodation',
  scholarship: 'scholarshipLabel',
  event: 'events',
  market_item: 'market',
  short: 'videos',
  post: 'post',
  blog_post: 'blog',
  help_request: 'help',
  turismo_journey: 'travel',
  country: 'destination',
};

function ResultIcon({ type }: { type: SearchEntityType }) {
  const className = 'text-accent';
  switch (type) {
    case 'post': return <FileText size={18} className="text-muted-foreground" />;
    case 'community_group': return <Users size={18} className={className} />;
    case 'profile': return <User size={18} className={className} />;
    case 'business': return <Briefcase size={18} className={className} />;
    case 'service': return <Briefcase size={18} className={className} />;
    case 'accommodation': return <Home size={18} className={className} />;
    case 'scholarship': return <GraduationCap size={18} className={className} />;
    case 'job': return <Briefcase size={18} className={className} />;
    case 'country': return <Globe size={18} className={className} />;
    case 'event': return <Calendar size={18} className={className} />;
    case 'market_item': return <ShoppingBag size={18} className={className} />;
    case 'short': return <Video size={18} className={className} />;
    case 'blog_post': return <Newspaper size={18} className={className} />;
    case 'help_request': return <HeartHandshake size={18} className={className} />;
    case 'turismo_journey': return <Compass size={18} className={className} />;
    default: return <SearchIcon size={18} className="text-muted-foreground" />;
  }
}

/** The recommendation engine's kinds, for the types that have one. */
const REC_KIND_BY_TYPE: Partial<Record<SearchEntityType, RecEntityKind>> = {
  post: 'post',
  community_group: 'community',
  profile: 'profile',
  business: 'specialist',
  service: 'service',
  accommodation: 'accommodation',
  job: 'job',
  event: 'event',
};

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = searchParams.get('q') || '';
  const { t } = useLanguage();

  const [inputValue, setInputValue] = useState(urlQuery);
  const [activeCategory, setActiveCategory] = useState('all');
  const [sortBy, setSortBy] = useState<'relevance' | 'new'>('relevance');

  const [results, setResults] = useState<SearchResult[]>([]);
  const [groups, setGroups] = useState<Array<{ group: SearchGroup; ids: string[] }>>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [degraded, setDegraded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * One controller for the in-flight search. A superseded request is aborted rather than
   * left to race: without this, a slow response for "port" can land after "porto" and
   * replace correct results with stale ones.
   */
  const abortRef = useRef<AbortController | null>(null);
  const activeTypes = useMemo(
    () => CATEGORY_TABS.find((tab) => tab.id === activeCategory)?.types,
    [activeCategory],
  );

  const execute = useCallback(async (query: string, types: readonly SearchEntityType[] | undefined, cursor: string | null) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (cursor) setLoadingMore(true); else setLoading(true);
    setError(null);

    try {
      const response = await runSearch({ q: query, types, cursor, signal: controller.signal });
      if (controller.signal.aborted) return;
      setResults((previous) => (cursor ? [...previous, ...response.results] : response.results));
      setGroups(response.groups);
      setNextCursor(response.nextCursor);
      setDegraded(response.degraded);
    } catch (caught) {
      if (controller.signal.aborted || (caught as Error)?.name === 'AbortError') return;
      setError((caught as Error)?.message || t('somethingWentWrong') || 'Search failed.');
      if (!cursor) {
        setResults([]);
        setGroups([]);
        setNextCursor(null);
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [t]);

  /**
   * The URL is the single source of truth for what is being searched, so this effect is
   * the ONLY place a search is started. A submit writes `?q=`; this reacts. Without that
   * rule a submit and a re-render can both fire the same request.
   */
  useEffect(() => {
    const query = urlQuery.trim();
    if (query.length < SEARCH_MIN_QUERY_LENGTH) {
      setResults([]);
      setGroups([]);
      setNextCursor(null);
      return;
    }
    // The strongest short-term intent signal the platform has. Only the topics and country
    // the server can DERIVE are stored — the raw query string is never persisted.
    recordSearch(query, 'search');
    void execute(query, activeTypes, null);
  }, [urlQuery, activeTypes, execute]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const submit = (value: string) => {
    const query = value.trim();
    if (query.length < SEARCH_MIN_QUERY_LENGTH) return;
    setSearchParams({ q: query });
  };

  const trackOpen = (result: SearchResult) => {
    if (result.type === 'country') {
      recordRecEvent({ type: 'country_view', countryId: result.id }, 'search');
      return;
    }
    const kind = REC_KIND_BY_TYPE[result.type];
    if (kind) recordRecEvent({ type: 'entity_open', kind, id: result.id }, 'search');
  };

  /**
   * Sorting is a VIEW over the page already fetched, never a refetch. "Newest" reorders
   * what is on screen; it does not ask the server for a different ranking, because
   * relevance ordering is the server's job and re-running the query to reverse it would
   * double the database work for a control most people toggle and toggle back.
   */
  const visibleResults = useMemo(() => {
    if (sortBy !== 'new') return results;
    return [...results].sort((a, b) => {
      const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
      const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;
      return bTime - aTime;
    });
  }, [results, sortBy]);

  /** Only groups with results are rendered — an empty heading is noise, not structure. */
  const sections = useMemo(() => {
    if (sortBy === 'new' || activeCategory !== 'all') {
      return [{ group: null as SearchGroup | null, results: visibleResults }];
    }
    const byKey = new Map(results.map((result) => [`${result.type}:${result.id}`, result]));
    return groups
      .map((section) => ({
        group: section.group,
        results: section.ids.map((key) => byKey.get(key)).filter((value): value is SearchResult => Boolean(value)),
      }))
      .filter((section) => section.results.length > 0);
  }, [groups, results, visibleResults, sortBy, activeCategory]);

  const hasQuery = urlQuery.trim().length >= SEARCH_MIN_QUERY_LENGTH;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="max-w-5xl mx-auto px-1 sm:px-4">
        <PageHeader
          backTo="/"
          icon={<SearchIcon className="text-accent shrink-0" size={28} />}
          title={t('search')}
          subtitle={t('searchEverythingDesc')}
        />
      </div>

      <div className="bg-background border-b border-border z-40">
        <div className="max-w-5xl mx-auto px-4 py-6">
          <PageFilterBar
            label={t('filters') || 'Filtrar por:'}
            searchValue={inputValue}
            onSearchChange={setInputValue}
            searchPlaceholder={t('searchPlaceholder')}
            onSearchKeyDown={(event) => { if (event.key === 'Enter') submit(inputValue); }}
            searchAutoFocus
            onSearchSubmit={() => submit(inputValue)}
            searchActionLabel={t('search')}
            className="mb-6"
          >
            <select
              value={sortBy}
              onChange={(event) => setSortBy(event.target.value as 'relevance' | 'new')}
              className={filterSelectClassName}
              aria-label={t('sortBy') || 'Ordenar'}
            >
              <option value="relevance">{t('relevance')}</option>
              <option value="new">{t('new')}</option>
            </select>
          </PageFilterBar>

          <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-2">
            {CATEGORY_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveCategory(tab.id)}
                className={cn(
                  'px-5 py-2.5 rounded-sm text-xs font-bold whitespace-nowrap transition-all border',
                  activeCategory === tab.id
                    ? 'bg-cta border-cta text-cta-foreground'
                    : 'bg-surface border-border text-muted-foreground hover:bg-surface-2 active:scale-95',
                )}
              >
                {t(tab.labelKey) || tab.labelKey}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-1 sm:px-4 py-8">
        {degraded && !loading && (
          <div className="mb-6 flex items-center gap-3 rounded-sm border border-border bg-surface-2 px-4 py-3">
            <AlertTriangle size={16} className="shrink-0 text-accent" />
            <p className="text-xs font-bold text-muted-foreground">
              {t('searchKeywordFallback') || 'A mostrar resultados por palavra-chave.'}
            </p>
          </div>
        )}

        {loading ? (
          <div className="space-y-4">
            {Array.from({ length: 6 }).map((_, index) => (
              <SearchResultSkeleton key={index} />
            ))}
          </div>
        ) : error ? (
          <EmptyState
            icon={<AlertTriangle size={32} className="text-muted-foreground" />}
            title={t('somethingWentWrong') || 'Algo correu mal'}
            description={error}
          />
        ) : !hasQuery ? (
          <EmptyState
            icon={<SearchIcon size={32} className="text-muted-foreground" />}
            title={t('startSearching')}
            description={t('searchEverythingDesc')}
          />
        ) : results.length === 0 ? (
          <EmptyState
            icon={<SearchIcon size={32} className="text-muted-foreground" />}
            title={`${t('noResultsFor')} "${urlQuery}"`}
            description={t('tryDifferentKeywords')}
          />
        ) : (
          <div className="space-y-10">
            {sections.map((section, sectionIndex) => (
              <section key={section.group ?? `section-${sectionIndex}`}>
                {section.group && (
                  <h2 className="mb-4 text-sm font-semibold text-foreground">
                    {t(GROUP_LABEL_KEYS[section.group]) || section.group}
                  </h2>
                )}
                <div className="grid grid-cols-1 gap-4">
                  {section.results.map((result, index) => (
                    <motion.div
                      key={`${result.type}-${result.id}`}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(index * 0.02, 0.2) }}
                    >
                      {result.type === 'profile'
                        ? <PersonCard result={result} onOpen={trackOpen} t={t} />
                        : <ResultCard result={result} onOpen={trackOpen} t={t} />}
                    </motion.div>
                  ))}
                </div>
              </section>
            ))}

            {nextCursor && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void execute(urlQuery.trim(), activeTypes, nextCursor)}
                  className="flex min-h-10 items-center justify-center gap-2 rounded-sm border border-border bg-surface px-6 py-2.5 text-xs font-bold text-foreground transition-colors hover:bg-surface-2 disabled:opacity-60"
                >
                  {loadingMore && <Loader2 size={14} className="animate-spin" />}
                  {t('loadMore') || 'Ver mais'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function EmptyState({ icon, title, description }: { icon: React.ReactNode; title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-border bg-surface-2">
        {icon}
      </div>
      <h3 className="mb-2 text-base font-semibold text-foreground">{title}</h3>
      <p className="max-w-md text-sm font-semibold text-muted-foreground">{description}</p>
    </div>
  );
}

/**
 * People keep an inline card with Accompany/Message actions, because acting on a person is
 * the common next step after finding them. Every other type links straight to its real
 * page rather than re-rendering a copy of it here — the old inline detail views drifted
 * from the pages they imitated and needed raw database rows to work.
 */
function PersonCard({ result, onOpen, t }: { result: SearchResult; onOpen: (result: SearchResult) => void; t: (key: string) => string }) {
  return (
    <div className="rounded-sm border border-border bg-surface p-5">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <Link
          to={result.link}
          onClick={() => onOpen(result)}
          className="mx-auto h-20 w-20 shrink-0 overflow-hidden rounded-full border border-border bg-surface-2 sm:mx-0"
        >
          <Avatar src={result.thumbnail} className="h-full w-full object-cover" />
        </Link>
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <Link to={result.link} onClick={() => onOpen(result)} className="block">
            <h3 className="truncate text-base font-semibold text-foreground">{result.title || t('user')}</h3>
          </Link>
          {result.description && (
            <p className="mt-1 line-clamp-2 text-sm font-semibold text-muted-foreground">{result.description}</p>
          )}
          {result.location && (
            <p className="mt-2 flex items-center justify-center gap-1.5 text-xs font-bold text-muted-foreground sm:justify-start">
              <MapPin size={12} className="shrink-0 text-accent" />
              {result.location}
            </p>
          )}
          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <Link
              to={result.link}
              onClick={() => onOpen(result)}
              className="min-h-10 flex-1 rounded-sm bg-cta px-5 py-2.5 text-center text-xs font-bold text-cta-foreground transition-colors hover:bg-cta-hover sm:flex-none"
            >
              {t('viewProfile')}
            </Link>
            <Link
              to={`/messages?type=user&id=${result.id}`}
              className="min-h-10 flex-1 rounded-sm border border-border bg-surface-2 px-5 py-2.5 text-center text-xs font-bold text-foreground transition-colors hover:bg-border sm:flex-none"
            >
              {t('messageBtn')}
            </Link>
            <AccompanyButton
              userId={result.id}
              userName={result.title}
              surface="search"
              className="flex-1 sm:flex-none [&>button]:w-full"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function ResultCard({ result, onOpen, t }: { result: SearchResult; onOpen: (result: SearchResult) => void; t: (key: string) => string }) {
  const metricEntries = Object.entries(result.metrics ?? {}).slice(0, 2);

  return (
    <Link
      to={result.link}
      onClick={() => onOpen(result)}
      className="group block rounded-sm border border-border bg-surface p-4 transition-colors hover:border-accent/40 sm:p-5"
    >
      <div className="flex items-center gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-border bg-surface-2">
          {result.thumbnail
            ? <img src={result.thumbnail} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
            : <ResultIcon type={result.type} />}
        </div>

        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="rounded-sm border border-accent/20 bg-accent/10 px-1.5 py-0.5 text-xs font-bold text-accent">
              {t(TYPE_LABEL_KEYS[result.type]) || result.type}
            </span>
            {result.category && (
              <span className="truncate text-xs font-bold text-muted-foreground">{result.category}</span>
            )}
            {result.location && (
              <span className="flex items-center gap-1 truncate text-xs font-bold text-muted-foreground">
                <MapPin size={10} className="shrink-0 text-accent" />
                {result.location}
              </span>
            )}
          </div>

          <h3 className="line-clamp-1 text-base font-semibold text-foreground transition-colors group-hover:text-accent">
            {result.title}
          </h3>

          {result.description && (
            <p className="mt-1 line-clamp-2 text-sm font-semibold text-muted-foreground">{result.description}</p>
          )}

          {(result.author || metricEntries.length > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {result.author && (
                <span className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground">
                  <span className="h-4 w-4 overflow-hidden rounded-full border border-border">
                    <Avatar src={result.author.avatar} className="h-full w-full object-cover" />
                  </span>
                  {result.author.name}
                </span>
              )}
              {metricEntries.map(([key, value]) => (
                <span key={key} className="text-xs font-bold text-muted-foreground">
                  {value} {t(key) || key}
                </span>
              ))}
            </div>
          )}
        </div>

        <ArrowRight size={18} className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1 group-hover:text-foreground" />
      </div>
    </Link>
  );
}
