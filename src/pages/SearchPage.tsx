import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search as SearchIcon, Users, Briefcase, ArrowRight, FileText, GraduationCap, Home, User,
  MapPin, ShoppingBag, Calendar, Globe, Video, HeartHandshake, Newspaper, Compass, Loader2,
  AlertTriangle, ThumbsUp, Eye, MessageCircle, Clapperboard, Play,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';
import { Avatar } from '../components/Avatar';
import { AccompanyButton } from '../components/AccompanyButton';
import { useAccompanyStatusBatch } from '../hooks/useAccompanyRelationship';
import { SearchResultSkeleton } from '../components/ui/Skeleton';
import { PageHeader } from '../components/ui/PageHeader';
import { PageFilterBar, SearchField, filterSelectClassName } from '../components/ui/PageFilters';
import { ShortsBrowseGrid } from '../components/shorts/ShortsBrowseGrid';
import { CompactAdCard } from '../components/ads/CompactAdCard';
import { useSearchAd } from '../lib/searchAds';
import { recordRecEvent, recordSearch } from '../lib/recommendations/signals';
import type { RecEntityKind } from '../lib/recommendations/types';
import { formatShortCount } from '../lib/shortsConfig';
import { flagEmojiToCountryCode } from '../lib/flagEmoji';
import {
  fetchPlaybackTokens, isPlaybackTokenUsable, shortMediaUrl, type ShortPlaybackToken,
} from '../lib/shortsClient';
import {
  SEARCH_MIN_QUERY_LENGTH,
  runSearch,
  type SearchEntityType,
  type SearchGroup,
  type SearchResult,
} from '../lib/searchClient';
import { VerifiedBadge } from '../components/VerifiedBadge';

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
  { id: 'content', labelKey: 'contentLabel', types: ['post', 'short', 'blog_post', 'turismo_journey'] },
  { id: 'help', labelKey: 'help', types: ['help_request'] },
];

const GROUP_LABEL_KEYS: Record<SearchGroup, string> = {
  people: 'people',
  communities: 'communities',
  opportunities: 'jobs',
  commerce: 'market',
  places: 'destination',
  content: 'contentLabel',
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
  short: 'shorts',
  post: 'postLabel',
  blog_post: 'articleLabel',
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

/**
 * The primary engagement number shown on a media tile's badge — one number, the same way
 * every existing card on this platform (ShortsGrid's view-count pill, PostCard's like
 * count) shows exactly one headline stat rather than a cluster of them.
 */
const METRIC_PRIORITY: readonly [key: string, icon: typeof ThumbsUp][] = [
  ['likes', ThumbsUp],
  ['views', Eye],
  ['members', Users],
  ['participants', Users],
  ['comments', MessageCircle],
  ['sales', ShoppingBag],
];

function primaryMetric(result: SearchResult): { icon: typeof ThumbsUp; value: string } | null {
  if (!result.metrics) return null;
  for (const [key, icon] of METRIC_PRIORITY) {
    const value = result.metrics[key];
    if (typeof value === 'number' && value > 0) {
      return { icon, value: formatShortCount(value) };
    }
  }
  return null;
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
  const { session } = useAuth();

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

  /**
   * Which content types the current query actually has something for — the smart-tabs
   * signal. Only recorded from an UNNARROWED ("all") fetch, so switching into a category
   * tab does not shrink this back down to just that tab's own type: the bar has to stay
   * stable while the user is filtering, not flicker as they narrow.
   *
   * Deliberately NOT re-derived with a second fetch when the user is already inside a
   * narrowed tab and types a new query — that would mean every search costs an extra
   * broad round trip just to keep tab visibility current, which trades away exactly the
   * "one query, one round trip" property this feature is built around for a cosmetic
   * detail. The tab bar simply keeps showing the previous query's tabs for that one edge
   * case until the user returns to "Todos".
   */
  const [availableTypes, setAvailableTypes] = useState<Set<SearchEntityType>>(new Set());

  // `t` only words an error message. Read through a ref, so the dictionary arriving after the
  // first paint (every language but Portuguese) does not re-run the search: that was a second
  // /api/search request and a flash of skeletons on every first visit.
  const tRef = useRef(t);
  tRef.current = t;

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
      if (!types && !cursor) {
        setAvailableTypes(new Set(response.results.map((result) => result.type)));
      }
    } catch (caught) {
      if (controller.signal.aborted || (caught as Error)?.name === 'AbortError') return;
      setError((caught as Error)?.message || tRef.current('somethingWentWrong') || 'Search failed.');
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
  }, []);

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

  const isDefaultView = sortBy === 'relevance' && activeCategory === 'all';

  /**
   * The top grid — this platform's equivalent of Instagram's own mixed "Top" results block:
   * one relevance-ordered grid of whatever has a thumbnail, Shorts included, rather than
   * segregating video into a section of its own below. Instagram does not give Reels a
   * separate heading inside search either — a Reel tile sits wherever it ranks, carrying
   * only a small play badge (added on MediaTile below) to still read as video at a glance.
   *
   * Pulled from the WHOLE ranked result list (not per group), because relevance ordering,
   * not content type, decides what leads a broad query. Capped at 9 (a clean 3x3 block) so
   * it reads as a highlight strip, not a second results page before the real one.
   */
  const topGridResults = useMemo(() => {
    if (!isDefaultView) return [];
    return results
      .filter((result) => {
        if (result.type === 'short') {
          // A Short's `thumbnail` is always null from the server by design (see
          // search_hydrate_v1's short branch / the 2026-09-12 poster-path migration) — only
          // the opaque posterPath/videoPath key comes back, and MediaTile mints its own
          // token for it below.
          const meta = result.meta as { posterPath?: unknown; videoPath?: unknown } | undefined;
          return Boolean(meta?.posterPath || meta?.videoPath);
        }
        return Boolean(result.thumbnail);
      })
      .slice(0, 9);
  }, [results, isDefaultView]);

  /**
   * Poster tokens for the Shorts inside the top grid above. Posters are served through the
   * same tokenized media route as full playback (the bucket is never addressable directly),
   * so a token is minted client-side here exactly like ShortsBrowseGrid/BusinessShortsTab do.
   */
  const [shortPosterTokens, setShortPosterTokens] = useState<Record<string, ShortPlaybackToken>>({});
  useEffect(() => {
    const ids = topGridResults
      .filter((result) => result.type === 'short' && !isPlaybackTokenUsable(shortPosterTokens[result.id]))
      .map((result) => result.id);
    if (ids.length === 0) return;
    let cancelled = false;
    fetchPlaybackTokens(ids)
      .then((minted) => { if (!cancelled) setShortPosterTokens((current) => ({ ...current, ...minted })); })
      .catch(() => {
        // A poster that never gets a token falls back to the placeholder icon MediaTile
        // already renders — not worth a toast for a grid the viewer is just browsing.
      });
    return () => { cancelled = true; };
    // `shortPosterTokens` deliberately absent — same guard every other Shorts poster grid uses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topGridResults]);

  /** Only groups with results are rendered — an empty heading is noise, not structure. */
  const sections = useMemo(() => {
    if (!isDefaultView) {
      return [{ group: null as SearchGroup | null, results: visibleResults }];
    }
    const pulledOutKeys = new Set(topGridResults.map((result) => `${result.type}:${result.id}`));
    const byKey = new Map(results.map((result) => [`${result.type}:${result.id}`, result]));
    return groups
      .map((section) => ({
        group: section.group,
        results: section.ids
          .map((key) => byKey.get(key))
          .filter((value): value is SearchResult => Boolean(value) && !pulledOutKeys.has(`${value.type}:${value.id}`)),
      }))
      .filter((section) => section.results.length > 0);
  }, [groups, results, visibleResults, isDefaultView, topGridResults]);

  const hasQuery = urlQuery.trim().length >= SEARCH_MIN_QUERY_LENGTH;

  // Every person row's accompany state in one request per result list, not one per row. A
  // specialist row accompanies the person behind the page (`author`), so theirs is in it too.
  const personIds = useMemo(
    () => results.flatMap((result) => {
      if (result.type === 'profile') return [result.id];
      if (result.type === 'business' && result.author) return [result.author.id];
      return [];
    }),
    [results],
  );
  const awaitingAccompany = useAccompanyStatusBatch(personIds);

  // One sponsored result above the answers — only when an ad answers this search
  // (lib/ads/searchPlan.ts), only once results are on screen, never inside a category tab.
  const searchAd = useSearchAd({
    enabled: hasQuery && !loading && !error && results.length > 0 && activeCategory === 'all',
    query: urlQuery.trim(),
  });

  /**
   * Smart tabs: "Todos" always shows; every other tab only shows once the current query
   * actually has something for it. Before a query is run — or on the rare tie-break case
   * above — that leaves just "Todos", which is the point: a wall of empty categories
   * before the visitor has even searched is exactly the clutter this avoids. The
   * currently-active tab always stays visible even if its own type ran dry (e.g. paging
   * exhausted it), so a selection never vanishes out from under the person who picked it.
   */
  const visibleTabs = useMemo(
    () => CATEGORY_TABS.filter((tab) => (
      tab.id === 'all'
      || tab.id === activeCategory
      || !tab.types
      || tab.types.some((type) => availableTypes.has(type))
    )),
    [availableTypes, activeCategory],
  );

  return (
    <div className="ui-page min-h-screen bg-background text-foreground">
      {/* The header stays on both states, by the owner's call: unlike the explore tab this
          screen is modelled on, /search is not a bottom-nav destination here — it is opened
          from the feed's search control — so the back arrow is the way out, and every other
          page on the platform carries this same bar. What the explore state drops is only
          what sits BELOW it: the explanatory copy, the card around the search field with its
          submit button, and the category pills. */}
      <div className="max-w-5xl mx-auto px-4">
        <PageHeader
          backTo="/"
          icon={<SearchIcon className="text-accent shrink-0" size={28} />}
          title={t('search')}
        />
        {hasQuery && (
          <p className="text-sm font-semibold text-muted-foreground mb-6">{t('searchEverythingDesc')}</p>
        )}
      </div>

      <div className={cn('bg-background z-40', hasQuery && 'border-b border-border')}>
        <div className={cn('max-w-5xl mx-auto px-4', hasQuery ? 'py-6' : 'pb-2 pt-2')}>
          {hasQuery ? (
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
          ) : (
            // The bare field, not PageFilterBar: the explore state has nothing to filter or
            // sort yet, and the card + "Pesquisar" button + filter funnel that bar brings
            // are three controls the reference screen does not have. Enter runs the search
            // (onKeyDown below), which is how that reference submits too. SearchField is the
            // design system's own primitive, so this is the same input, just unwrapped.
            <SearchField
              value={inputValue}
              onValueChange={setInputValue}
              placeholder={t('searchPlaceholder')}
              onKeyDown={(event) => { if (event.key === 'Enter') submit(inputValue); }}
              autoFocus
              wrapperClassName="md:w-full"
            />
          )}

          {/* Only once there is something to narrow. Before a query `visibleTabs` is a
              single lone "Todos" pill — a control that filters nothing, sitting exactly
              where the reference screen has the first row of tiles. */}
          <div className={cn('flex items-center gap-2 overflow-x-auto scrollbar-hide pb-2', !hasQuery && 'hidden')}>
            {visibleTabs.map((tab) => (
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

      {/* No top padding before the browse grid: in the reference the first row of tiles
          starts directly under the search field. A real result list still gets its normal
          breathing room. */}
      <div className={cn('max-w-5xl mx-auto px-4', hasQuery ? 'py-8' : 'py-0')}>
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
          // Instagram's own Explore/search tab is never a blank "type something" prompt —
          // it opens straight into a full grid to browse. This is that surface here: the
          // same infinite Shorts browse grid /videos mounts (fetchBrowseFeed, tokenized
          // posters, the real full-screen player on tap), reused rather than forked, filling
          // the page edge-to-edge (`-mx-4` cancels this container's own gutter for just this
          // block) the way the reference screenshot showed it.
          <div className="-mx-4">
            <ShortsBrowseGrid
              enabled={Boolean(session)}
              // The Explore grid carries sponsored tiles (HIMMIH Ads, placement EXPLORE).
              sponsored
              emptyMessage={t('noShortsYet') || 'Ainda não há Shorts para mostrar.'}
              endMessage={t('noMoreShorts') || 'Viste todos os Shorts por agora.'}
            />
          </div>
        ) : results.length === 0 ? (
          <EmptyState
            icon={<SearchIcon size={32} className="text-muted-foreground" />}
            title={`${t('noResultsFor')} "${urlQuery}"`}
            description={t('tryDifferentKeywords')}
          />
        ) : (
          <div className="space-y-10">
            {searchAd && (
              <CompactAdCard key={searchAd.slotKey} choice={searchAd} viewerId={session?.user?.id ?? null} />
            )}

            {topGridResults.length > 0 && (
              <section>
                {/* Edge-to-edge, no per-tile border/padding — the same tight grid every
                    poster grid on this platform uses (ShortsGrid.tsx). Identification
                    lives on the tile the tap lands on, not on a caption card; a search
                    result exists to be opened, and a Short in this grid carries its own
                    play badge so it still reads as video, Instagram's own convention for
                    mixing Reels into a single results grid instead of a section of their
                    own. */}
                <div className="grid grid-cols-2 gap-[2px] bg-background sm:grid-cols-3">
                  {topGridResults.map((result, index) => (
                    <MediaTile
                      key={`${result.type}-${result.id}`}
                      result={result}
                      index={index}
                      onOpen={trackOpen}
                      token={result.type === 'short' ? shortPosterTokens[result.id] : undefined}
                    />
                  ))}
                </div>
              </section>
            )}

            {sections.map((section, sectionIndex) => (
              <section key={section.group ?? `section-${sectionIndex}`}>
                {section.group && (
                  <h2 className="mb-4 text-sm font-semibold text-foreground">
                    {t(GROUP_LABEL_KEYS[section.group]) || section.group}
                  </h2>
                )}
                {section.group === 'people' ? (
                  <div className="divide-y divide-border rounded-sm border border-border bg-surface">
                    {section.results.map((result, index) => (
                      <motion.div
                        key={`${result.type}-${result.id}`}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(index * 0.02, 0.2) }}
                      >
                        {result.type === 'business'
                          ? <SpecialistRow result={result} onOpen={trackOpen} t={t} awaitingAccompany={awaitingAccompany} />
                          : <PersonRow result={result} onOpen={trackOpen} t={t} awaitingAccompany={awaitingAccompany} />}
                      </motion.div>
                    ))}
                  </div>
                ) : section.group === 'communities' ? (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                    {section.results.map((result, index) => (
                      <motion.div
                        key={`${result.type}-${result.id}`}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(index * 0.02, 0.2) }}
                      >
                        <GroupCard result={result} onOpen={trackOpen} t={t} />
                      </motion.div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4">
                    {section.results.map((result, index) => (
                      <motion.div
                        key={`${result.type}-${result.id}`}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(index * 0.02, 0.2) }}
                      >
                        {result.type === 'profile'
                          ? <PersonRow result={result} onOpen={trackOpen} t={t} awaitingAccompany={awaitingAccompany} bordered />
                          : result.type === 'business'
                            ? <SpecialistRow result={result} onOpen={trackOpen} t={t} awaitingAccompany={awaitingAccompany} bordered />
                            : <ResultCard result={result} onOpen={trackOpen} t={t} />}
                      </motion.div>
                    ))}
                  </div>
                )}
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
 * The "Pessoas" row: one dense line per person — avatar, name, a location/profession
 * subtitle, and the accompany action on the right — matching the compact list density a
 * broad search's People section uses everywhere else on the platform (MyGroups' member
 * rows, the specialists list), rather than the tall standalone card the old SearchPage
 * built one-off for this single surface.
 */
function PersonRow({
  result, onOpen, t, awaitingAccompany, bordered,
}: {
  result: SearchResult; onOpen: (result: SearchResult) => void; t: (key: string) => string;
  awaitingAccompany: boolean; bordered?: boolean;
}) {
  return (
    <div className={cn('flex items-center gap-3 p-4', bordered && 'rounded-sm border border-border bg-surface')}>
      <Link
        to={result.link}
        onClick={() => onOpen(result)}
        className="h-14 w-14 shrink-0 overflow-hidden rounded-full border border-border bg-surface-2"
      >
        <Avatar src={result.thumbnail} className="h-full w-full object-cover" />
      </Link>
      <div className="min-w-0 flex-1">
        <Link to={result.link} onClick={() => onOpen(result)} className="block">
          <h3 className="truncate text-sm font-semibold text-foreground">{result.title || t('user')}</h3>
        </Link>
        {(result.category || result.location) && (
          <p className="mt-0.5 flex items-center gap-1 truncate text-xs font-bold text-muted-foreground">
            {result.category && <span className="truncate">{result.category}</span>}
            {result.category && result.location && <span>·</span>}
            {result.location && (
              <span className="flex items-center gap-1 truncate">
                <MapPin size={10} className="shrink-0 text-accent" />
                {result.location}
              </span>
            )}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Link
          to={`/messages?type=user&id=${result.id}`}
          aria-label={t('messageBtn')}
          className="hidden h-9 items-center justify-center rounded-sm border border-border bg-surface-2 px-3 text-xs font-bold text-foreground transition-colors hover:bg-border sm:flex"
        >
          {t('messageBtn')}
        </Link>
        <AccompanyButton userId={result.id} userName={result.title} surface="search" iconOnly awaitingList={awaitingAccompany} />
      </div>
    </div>
  );
}

/**
 * A specialist result — same dense row density as PersonRow, with the "Especialista" badge
 * and the category that say what this person does. A specialist's page is their profile
 * (one profile per person, 2026-10-23): the row opens it, and the action is the same
 * person-to-person Acompanhar as PersonRow's, on the person behind the page (`author`). A
 * result that names no person offers no action rather than one on the wrong id.
 */
function SpecialistRow({
  result, onOpen, t, awaitingAccompany, bordered,
}: {
  result: SearchResult; onOpen: (result: SearchResult) => void; t: (key: string) => string;
  awaitingAccompany: boolean; bordered?: boolean;
}) {
  const verified = Boolean((result.meta as { verified?: boolean } | undefined)?.verified);

  return (
    <div className={cn('flex items-center gap-3 p-4', bordered && 'rounded-sm border border-border bg-surface')}>
      <Link
        to={result.link}
        onClick={() => onOpen(result)}
        className="h-14 w-14 shrink-0 overflow-hidden rounded-sm border border-border bg-surface-2"
      >
        {result.thumbnail
          ? <img src={result.thumbnail} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
          : <div className="flex h-full w-full items-center justify-center"><Briefcase size={20} className="text-accent" /></div>}
      </Link>
      <div className="min-w-0 flex-1">
        <Link to={result.link} onClick={() => onOpen(result)} className="block">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate text-sm font-semibold text-foreground">{result.title}</h3>
            {verified && <VerifiedBadge size={15} label={t('verified') || 'Verificado'} />}
          </div>
        </Link>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs font-bold text-muted-foreground">
          <span className="shrink-0 rounded-sm border border-accent/20 bg-accent/10 px-1 py-0 text-[10px] font-bold text-accent">
            {t('specialist')}
          </span>
          {result.category && <span className="truncate">· {result.category}</span>}
          {result.location && (
            <span className="flex items-center gap-1 truncate">
              <MapPin size={10} className="shrink-0 text-accent" />
              {result.location}
            </span>
          )}
        </p>
      </div>
      {result.author && (
        <div className="shrink-0">
          <AccompanyButton userId={result.author.id} userName={result.title} surface="search" iconOnly awaitingList={awaitingAccompany} />
        </div>
      )}
    </div>
  );
}

/**
 * The community/group tile: cover image (or the group's flag, the same avatar
 * community_groups already carries and the group page already renders via
 * flagcdn.com — reused verbatim rather than falling back to a generic icon) + name +
 * member count.
 *
 * `h-full` + `flex flex-col` on the root and `flex-1 justify-between` on the content block
 * are what make every tile in a row match height regardless of a one-line vs. two-line
 * name or a present-vs-absent member count: CSS Grid already stretches each grid item
 * (the motion.div wrapper) to the row's tallest neighbor, but that stretch only reaches
 * the tile's own visible border if the tile itself is told to fill it.
 */
function GroupCard({ result, onOpen, t }: { result: SearchResult; onOpen: (result: SearchResult) => void; t: (key: string) => string }) {
  const members = result.metrics?.members;
  const flag = typeof result.meta?.flag === 'string' ? (result.meta.flag as string) : null;
  const flagCode = flag ? flagEmojiToCountryCode(flag) : null;

  return (
    <Link
      to={result.link}
      onClick={() => onOpen(result)}
      className="group flex h-full flex-col overflow-hidden rounded-sm border border-border bg-surface transition-colors hover:border-accent/40"
    >
      <div className="aspect-[16/9] w-full shrink-0 overflow-hidden bg-surface-2">
        {result.thumbnail ? (
          <img src={result.thumbnail} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
        ) : flagCode ? (
          <img src={`https://flagcdn.com/w160/${flagCode}.png`} alt="" className="h-full w-full object-cover" />
        ) : flag ? (
          <div className="flex h-full w-full items-center justify-center text-2xl">{flag}</div>
        ) : (
          <div className="flex h-full w-full items-center justify-center">
            <Users size={20} className="text-accent" />
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col justify-between p-2">
        <h3 className="line-clamp-2 text-xs font-semibold leading-snug text-foreground transition-colors group-hover:text-accent">
          {result.title}
        </h3>
        {typeof members === 'number' && members > 0 && (
          <p className="mt-1 flex items-center gap-1 text-[11px] font-bold text-muted-foreground">
            <Users size={10} className="shrink-0 text-accent" />
            {formatShortCount(members)} {t('members')}
          </p>
        )}
      </div>
    </Link>
  );
}

/**
 * The top grid's tile: image plus one engagement badge over a flat black scrim, and nothing
 * else — the exact tile shape ShortsGrid.tsx already uses for its own view-count pill. No
 * caption card, no author row, no border or rounding on the tile itself; the grid
 * container's 2px gap is what separates tiles, same as ShortsGrid. A search result exists
 * to be opened, not to be read in place, so identification rides on the tap, not the tile.
 *
 * A Short is rendered by the SAME tile, not a fork: its poster is never a plain public URL
 * on this platform (the bucket is not addressable directly), so it resolves through the
 * tokenized media route via the `token` SearchPage already minted for it, the same way
 * ShortsBrowseGrid/BusinessShortsTab do — and it carries a small Reel badge (top-right,
 * the same "this is a video" marker TurismoFeedCard already uses for a video story) so it
 * still reads as video at a glance among the photo tiles, matching how Instagram's own
 * mixed search grid marks a Reel rather than giving it a section of its own.
 */
function MediaTile({
  result, index, onOpen, token,
}: { result: SearchResult; index: number; onOpen: (result: SearchResult) => void; token?: ShortPlaybackToken }) {
  const isShort = result.type === 'short';
  const shortMeta = isShort
    ? (result.meta as { posterPath?: string | null; videoPath?: string | null } | undefined)
    : undefined;
  const posterUrl = isShort
    ? shortMediaUrl(result.id, shortMeta?.posterPath || shortMeta?.videoPath || null, token)
    : (result.thumbnail ?? null);

  // Views lead a Short's badge — matching every other Shorts surface on this platform —
  // rather than the generic likes-first priority the rest of the grid uses.
  const metric = isShort
    ? (typeof result.metrics?.views === 'number' && result.metrics.views > 0
      ? { icon: Eye, value: formatShortCount(result.metrics.views) }
      : null)
    : primaryMetric(result);
  const MetricIcon = metric?.icon;

  return (
    <Link
      to={result.link}
      onClick={() => onOpen(result)}
      aria-label={result.title}
      className="group relative block aspect-[4/3] overflow-hidden bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
    >
      {posterUrl ? (
        <img
          src={posterUrl}
          alt=""
          loading={index < 6 ? 'eager' : 'lazy'}
          fetchPriority={index < 3 ? 'high' : 'auto'}
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          referrerPolicy={isShort ? undefined : 'no-referrer'}
        />
      ) : isShort ? (
        <div className="flex h-full w-full items-center justify-center">
          <Clapperboard size={20} className="text-muted-foreground" />
        </div>
      ) : null}

      {isShort && (
        <span className="pointer-events-none absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/65 text-white">
          <Play size={12} fill="currentColor" />
        </span>
      )}

      {metric && MetricIcon && (
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-sm bg-black/55 px-1.5 py-0.5 text-[11px] font-bold text-white">
          <MetricIcon size={11} />
          {metric.value}
        </span>
      )}
    </Link>
  );
}

/**
 * A type-specific fact worth a line of its own — currently just the awarding institution
 * on a scholarship (`meta.provider`, e.g. "Fundação The Cedav"), which is exactly the
 * "instituição de ensino" information a scholarship search needs to show and which the
 * generic category/location row has no slot for. Extend this, not ResultCard's markup
 * directly, when another type gains a fact like this.
 */
function typeSpecificFact(result: SearchResult): string | null {
  if (result.type === 'scholarship') {
    const provider = (result.meta as { provider?: string } | undefined)?.provider;
    return typeof provider === 'string' && provider.trim() ? provider : null;
  }
  return null;
}

function ResultCard({ result, onOpen, t }: { result: SearchResult; onOpen: (result: SearchResult) => void; t: (key: string) => string }) {
  const metricEntries = Object.entries(result.metrics ?? {}).slice(0, 2);
  const fact = typeSpecificFact(result);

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

          {fact && (
            <p className="mt-0.5 truncate text-xs font-bold text-accent">{fact}</p>
          )}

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
