import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search as SearchIcon, Users, Briefcase, ArrowLeft, FileText, GraduationCap, Home, User,
  ShoppingBag, Calendar, Globe, Video, HeartHandshake, Newspaper, Compass, Loader2, ChevronRight,
  AlertTriangle, ThumbsUp, Eye, MessageCircle, Clapperboard, Play,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';
import { Avatar } from '../components/Avatar';
import { AccompanyButton } from '../components/AccompanyButton';
import { useAccompanyStatusBatch } from '../hooks/useAccompanyRelationship';
import { Skeleton } from '../components/ui/Skeleton';
import { UiEmptyState } from '../components/ui/Surface';
import { FilterDialog, SearchField, filterSelectClassName, filterToggleClassName } from '../components/ui/PageFilters';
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
import '../components/ui/listRows.css';
import './contentPages.css';
import { mediaSrc } from '../lib/platform';
import { useGoBack } from '../hooks/useGoBack';
import { countryCodeByName } from '../lib/geo/countries';

/**
 * Country pages live at `/countries/<iso2>` (ISO list). Search used to emit the
 * database UUID (`/countries/<uuid>`), which CountryDetailPage correctly rejects.
 */
function searchResultHref(result: SearchResult): string {
  if (result.type === 'country') {
    const code = countryCodeByName(result.title);
    if (code) return `/countries/${code.toLowerCase()}`;
  }
  return result.link;
}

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
  events: 'events',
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
  const goBack = useGoBack('/');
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
   * The top grid — the mixed "Top" results block: one relevance-ordered grid of whatever
   * has a thumbnail, Shorts included, rather than segregating video into a section of its
   * own below. Shorts get no separate heading inside search either — a Short's tile sits
   * wherever it ranks, carrying only a small play badge (added on MediaTile below) to still
   * read as video at a glance.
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
      <div className="ui-shell">
        {/* The field IS the header (the owner, 2026-10-29: "mais profissional, não
            fugindo do cabeçalho"): the back circle and the search pill on the bar's one line, the pill
            the same height and roundness as the bar's circles, filled, with no outline — and nothing
            between the bar and the results. Once a search has run, the types and the order are the
            funnel's, in the bar's corner, in the sheet every page's filters open in (the owner,
            2026-10-30: "no canto superior dentro do botão de filtro e abrir em modal como os outros").
            Enter, or the keyboard's search key, runs the search; the page's name is the bar's heading
            for screen readers. */}
        <header className="ui-bar search-bar">
          <button type="button" className="ui-control" onClick={goBack} aria-label={t('back') || 'Voltar'}>
            <ArrowLeft size={20} />
          </button>
          <h1 className="sr-only">{t('search')}</h1>
          <SearchField
            variant="filled"
            value={inputValue}
            onValueChange={setInputValue}
            placeholder={t('searchPlaceholder')}
            onKeyDown={(event) => { if (event.key === 'Enter') submit(inputValue); }}
            enterKeyHint="search"
            aria-label={t('search')}
            autoFocus
            wrapperClassName="min-w-0 flex-1 md:w-auto"
          />
          {/* Only once there is something to narrow: before a query the funnel would open onto a lone
              "Todos". The slot is PageHeader's own, where FilterDialog seats its trigger. */}
          {hasQuery && (
            <>
              <div id="page-header-filter-actions" className="flex items-center" />
              <FilterDialog title={t('filters')} triggerLabel={t('filters')}>
                <div role="group" aria-label={t('category') || 'Categoria'} className="flex flex-wrap gap-2">
                  {visibleTabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={activeCategory === tab.id}
                      onClick={() => setActiveCategory(tab.id)}
                      className={filterToggleClassName(activeCategory === tab.id)}
                    >
                      {t(tab.labelKey) || tab.labelKey}
                    </button>
                  ))}
                </div>
                <select
                  value={sortBy}
                  onChange={(event) => setSortBy(event.target.value as 'relevance' | 'new')}
                  className={filterSelectClassName}
                  aria-label={t('sortBy') || 'Ordenar'}
                >
                  <option value="relevance">{t('relevance')}</option>
                  <option value="new">{t('new')}</option>
                </select>
              </FilterDialog>
            </>
          )}
        </header>

        {/* No top padding before the browse grid: in the reference the first row of tiles
            starts directly under the search field. The results are the list of Settings (the owner,
            2026-11-01): a heading per group, a card of rows under it, each row leading to its own screen. */}
        <div className={cn(hasQuery ? 'ui-list-page content-page' : 'py-0')}>
          {degraded && !loading && (
            <div className="ui-card">
              <div className="ui-list-row">
                <AlertTriangle size={18} className="ui-list-icon" aria-hidden="true" />
                <p className="ui-list-desc">{t('searchKeywordFallback')}</p>
              </div>
            </div>
          )}

          {loading ? (
            <div className="ui-card" aria-busy="true">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="ui-list-row content-skeleton-row" aria-hidden="true">
                  <Skeleton className="size-11 shrink-0" />
                  <div className="ui-list-main">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <UiEmptyState
              icon={<AlertTriangle size={26} />}
              title={t('somethingWentWrong') || 'Algo correu mal'}
              desc={<span role="alert" className="text-error">{error}</span>}
            />
          ) : !hasQuery ? (
            // The search tab is never a blank "type something" prompt — it opens straight
            // into a full grid to browse: the
            // same infinite Shorts browse grid /videos mounts (fetchBrowseFeed, tokenized
            // posters, the real full-screen player on tap), reused rather than forked. It is framed
            // like the Guardados cart's grid (the owner, 2026-10-30), at this container's own gutter:
            // the 4px the bar and the cart keep on a phone (platform-mobile-card-gutter), 16px from 640px.
            <ShortsBrowseGrid
              enabled={Boolean(session)}
              // The Explore grid carries sponsored tiles (HIMMIH Ads, placement EXPLORE).
              sponsored
              emptyMessage={t('noShortsYet') || 'Ainda não há Shorts para mostrar.'}
              endMessage={t('noMoreShorts') || 'Viste todos os Shorts por agora.'}
            />
          ) : results.length === 0 ? (
            <UiEmptyState
              icon={<SearchIcon size={26} />}
              title={`${t('noResultsFor')} "${urlQuery}"`}
              desc={t('tryDifferentKeywords')}
            />
          ) : (
            <>
              {searchAd && (
                <CompactAdCard key={searchAd.slotKey} choice={searchAd} viewerId={session?.user?.id ?? null} />
              )}

              {topGridResults.length > 0 && (
                <section>
                  {/* No per-tile border/padding, in the card every grid of contents wears (the
                      Guardados cart's, ShortsGrid.tsx). Identification
                      lives on the tile the tap lands on, not on a caption card; a search
                      result exists to be opened, and a Short in this grid carries its own
                      play badge so it still reads as video among the photo tiles, mixed into
                      the one results grid instead of set apart in a section of its own. */}
                  <div className="ui-card ui-card--flush grid grid-cols-2 gap-[2px] sm:grid-cols-3">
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
                    <h2 className="ui-list-heading">{t(GROUP_LABEL_KEYS[section.group]) || section.group}</h2>
                  )}
                  <div className="ui-card">
                    {section.results.map((result) => (
                      <ResultRow key={`${result.type}-${result.id}`} result={result} onOpen={trackOpen} t={t} awaitingAccompany={awaitingAccompany} />
                    ))}
                  </div>
                </section>
              ))}

              {nextCursor && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void execute(urlQuery.trim(), activeTypes, nextCursor)}
                  className="ui-pill ui-pill--keep-label w-full"
                >
                  {loadingMore && <Loader2 size={14} className="animate-spin" />}
                  {t('seeMore')}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

type Translate = (key: string) => string;

/** One result as a row, whatever it is: the row of its kind. */
function ResultRow({ result, onOpen, t, awaitingAccompany }: {
  result: SearchResult; onOpen: (result: SearchResult) => void; t: Translate; awaitingAccompany: boolean;
}) {
  if (result.type === 'profile') return <PersonRow result={result} onOpen={onOpen} t={t} awaitingAccompany={awaitingAccompany} />;
  if (result.type === 'business') return <SpecialistRow result={result} onOpen={onOpen} t={t} awaitingAccompany={awaitingAccompany} />;
  if (result.type === 'community_group') return <GroupRow result={result} onOpen={onOpen} t={t} />;
  return <TypedRow result={result} onOpen={onOpen} t={t} />;
}

/**
 * The "Pessoas" row: avatar, name, a location/profession line, and the actions on the right — the compact
 * list density a broad search's People section uses everywhere else on the platform.
 */
function PersonRow({ result, onOpen, t, awaitingAccompany }: {
  result: SearchResult; onOpen: (result: SearchResult) => void; t: Translate; awaitingAccompany: boolean;
}) {
  return (
    <div className="ui-list-row">
      <Link to={result.link} onClick={() => onOpen(result)} className="settings-avatar" aria-label={result.title || t('user')}>
        <Avatar src={result.thumbnail} className="h-full w-full object-cover" />
      </Link>
      <Link to={result.link} onClick={() => onOpen(result)} className="ui-list-main">
        <span className="ui-list-title">{result.title || t('user')}</span>
        {(result.category || result.location) && (
          <span className="ui-list-desc">{[result.category, result.location].filter(Boolean).join(' · ')}</span>
        )}
      </Link>
      <div className="flex shrink-0 items-center gap-2">
        <Link to={`/messages?type=user&id=${result.id}`} aria-label={t('messageBtn')} className="ui-pill content-phone-hidden">
          {t('messageBtn')}
        </Link>
        <AccompanyButton userId={result.id} userName={result.title} surface="search" iconOnly awaitingList={awaitingAccompany} />
      </div>
    </div>
  );
}

/**
 * A specialist result — the person row's density, with "Especialista" and the category that say what this
 * person does. A specialist's page is their profile (one profile per person, 2026-10-23): the row opens it,
 * and the action is the same person-to-person Acompanhar as the person row's, on the person behind the page
 * (`author`). A result that names no person offers no action rather than one on the wrong id.
 */
function SpecialistRow({ result, onOpen, t, awaitingAccompany }: {
  result: SearchResult; onOpen: (result: SearchResult) => void; t: Translate; awaitingAccompany: boolean;
}) {
  const verified = Boolean((result.meta as { verified?: boolean } | undefined)?.verified);

  return (
    <div className="ui-list-row">
      <Link to={result.link} onClick={() => onOpen(result)} className="ui-row-thumb" aria-label={result.title}>
        {result.thumbnail
          ? <img src={mediaSrc(result.thumbnail)} alt="" referrerPolicy="no-referrer" />
          : <Briefcase size={20} className="text-accent" aria-hidden="true" />}
      </Link>
      <Link to={result.link} onClick={() => onOpen(result)} className="ui-list-main">
        <span className="ui-list-title content-meta">
          <span className="truncate">{result.title}</span>
          {verified && <VerifiedBadge size={15} label={t('verified') || 'Verificado'} />}
        </span>
        <span className="ui-list-desc">{[t('specialist'), result.category, result.location].filter(Boolean).join(' · ')}</span>
      </Link>
      {result.author && (
        <div className="shrink-0">
          <AccompanyButton userId={result.author.id} userName={result.title} surface="search" iconOnly awaitingList={awaitingAccompany} />
        </div>
      )}
    </div>
  );
}

/**
 * The community/group row: the group's cover (or its flag, the same avatar community_groups already carries and
 * the group page already renders via flagcdn.com — reused verbatim rather than a generic icon), the name and the
 * member count.
 */
function GroupRow({ result, onOpen, t }: { result: SearchResult; onOpen: (result: SearchResult) => void; t: Translate }) {
  const members = result.metrics?.members;
  const flag = typeof result.meta?.flag === 'string' ? (result.meta.flag as string) : null;
  const flagCode = flag ? flagEmojiToCountryCode(flag) : null;

  return (
    <Link to={result.link} onClick={() => onOpen(result)} className="ui-list-row">
      <span className="ui-row-thumb" aria-hidden="true">
        {result.thumbnail ? (
          <img src={mediaSrc(result.thumbnail)} alt="" referrerPolicy="no-referrer" />
        ) : flagCode ? (
          <img src={`https://flagcdn.com/w160/${flagCode}.png`} alt="" />
        ) : flag ? (
          flag
        ) : (
          <Users size={20} className="text-accent" />
        )}
      </span>
      <span className="ui-list-main">
        <span className="ui-list-title content-clamp-2">{result.title}</span>
        {typeof members === 'number' && members > 0 && (
          <span className="ui-list-desc">{formatShortCount(members)} {t('members')}</span>
        )}
      </span>
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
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
 * ShortsBrowseGrid/BusinessShortsTab do — and it carries a small play badge (top-right,
 * the same "this is a video" marker TurismoFeedCard already uses for a video story) so it
 * still reads as video at a glance among the photo tiles, marked in the mixed grid rather
 * than given a section of its own.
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
      to={searchResultHref(result)}
      onClick={() => onOpen(result)}
      aria-label={result.title}
      className="group relative block aspect-[4/3] overflow-hidden bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
    >
      {posterUrl ? (
        <img
          src={mediaSrc(posterUrl)}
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
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-sm bg-black/55 px-1.5 py-0.5 text-xs font-bold text-white">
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

/** Any other result: its picture or the mark of its type, what it is and where, a line of it, who and how many. */
function TypedRow({ result, onOpen, t }: { result: SearchResult; onOpen: (result: SearchResult) => void; t: Translate }) {
  const metricEntries = Object.entries(result.metrics ?? {}).slice(0, 2);
  const fact = typeSpecificFact(result);
  const about = [t(TYPE_LABEL_KEYS[result.type]) || result.type, result.category, result.location].filter(Boolean).join(' · ');
  const people = [result.author?.name, ...metricEntries.map(([key, value]) => `${value} ${t(key) || key}`)].filter(Boolean).join(' · ');

  const href = searchResultHref(result);
  return (
    <Link to={href} onClick={() => onOpen(result)} className="ui-list-row">
      <span className="ui-row-thumb" aria-hidden="true">
        {result.thumbnail
          ? <img src={mediaSrc(result.thumbnail)} alt="" referrerPolicy="no-referrer" />
          : <ResultIcon type={result.type} />}
      </span>
      <span className="ui-list-main">
        <span className="ui-list-title content-clamp-2">{result.title}</span>
        <span className="ui-list-desc">{about}</span>
        {fact && <span className="ui-list-desc content-strong">{fact}</span>}
        {result.description && <span className="ui-list-desc content-clamp-2">{result.description}</span>}
        {people && <span className="ui-list-desc">{people}</span>}
      </span>
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </Link>
  );
}
