import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search as SearchIcon, Users, Briefcase, ArrowLeft, FileText, GraduationCap, Home, User,
  ShoppingBag, Calendar, Globe, Video, HeartHandshake, Newspaper, ChevronRight,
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
import { SearchDiscoveryRails } from '../components/SearchDiscoveryRails';
import { SearchRelatedThemes } from '../components/SearchRelatedThemes';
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
  useSearchSuggestions,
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
  { id: 'jobs', labelKey: 'jobs', types: ['job', 'organization'] },
  { id: 'housing', labelKey: 'accommodations', types: ['accommodation'] },
  { id: 'destinations', labelKey: 'destinations', types: ['country'] },
  { id: 'market', labelKey: 'market', types: ['market_item', 'organization', 'service'] },
  { id: 'events', labelKey: 'events', types: ['event'] },
  // Scholarships + institutions (business pages) + practical guides.
  { id: 'education', labelKey: 'education', types: ['scholarship', 'business', 'organization', 'blog_post'] },
  { id: 'content', labelKey: 'contentLabel', types: ['post', 'short', 'blog_post'] },
  { id: 'help', labelKey: 'help', types: ['help_request'] },
];

/** Preview rows per type section before "Ver mais" expands that genre. */
const SECTION_PREVIEW = 6;
/** How many genre sections mount on the first paint — the rest arrive on scroll. */
const INITIAL_REVEALED_GENRES = 1;

/**
 * Fallback order when the planner has not yet ranked a type. Primary types from the
 * server always win; this list only fills the queue so scroll can discover the rest
 * without one giant first response.
 */
const GENRE_FALLBACK_ORDER: readonly SearchEntityType[] = [
  'profile', 'post', 'business', 'blog_post', 'accommodation', 'job',
  'organization', 'service', 'market_item', 'community_group', 'event',
  'scholarship', 'country', 'help_request', 'short',
];

const TYPE_LABEL_KEYS: Record<SearchEntityType, string> = {
  profile: 'people',
  business: 'specialist',
  organization: 'tpCompany',
  community_group: 'communities',
  job: 'job',
  service: 'service',
  accommodation: 'accommodation',
  scholarship: 'scholarshipLabel',
  event: 'events',
  market_item: 'marketCentral',
  short: 'shorts',
  post: 'postLabel',
  blog_post: 'articleLabel',
  help_request: 'help',
  country: 'destination',
};

function ResultIcon({ type }: { type: SearchEntityType }) {
  const className = 'text-accent';
  switch (type) {
    case 'post': return <FileText size={18} className="text-muted-foreground" />;
    case 'community_group': return <Users size={18} className={className} />;
    case 'profile': return <User size={18} className={className} />;
    case 'business': return <Briefcase size={18} className={className} />;
    case 'organization': return <Briefcase size={18} className={className} />;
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

function primaryMetric(result: SearchResult, locale = 'pt'): { icon: typeof ThumbsUp; value: string } | null {
  if (!result.metrics) return null;
  for (const [key, icon] of METRIC_PRIORITY) {
    const value = result.metrics[key];
    if (typeof value === 'number' && value > 0) {
      return { icon, value: formatShortCount(value, locale) };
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
  const { t, language } = useLanguage();
  const { session } = useAuth();

  const [inputValue, setInputValue] = useState(urlQuery);
  useEffect(() => { setInputValue(urlQuery); }, [urlQuery]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [activeCategory, setActiveCategory] = useState('all');
  const [sortBy, setSortBy] = useState<'relevance' | 'new'>('relevance');
  // Debounced 300ms autocomplete — typing must not fire one Worker request per keystroke.
  const { suggestions } = useSearchSuggestions(inputValue, suggestOpen);

  const [results, setResults] = useState<SearchResult[]>([]);
  const [groups, setGroups] = useState<Array<{ group: SearchGroup; ids: string[] }>>([]);
  const [primaryTypes, setPrimaryTypes] = useState<SearchEntityType[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [degraded, setDegraded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Types whose section is expanded past the 6-row preview. */
  const [expandedTypes, setExpandedTypes] = useState<Set<SearchEntityType>>(() => new Set());
  /** Extra rows loaded via type-scoped fetch (scroll reveal or "Ver mais"). */
  const [typeExtras, setTypeExtras] = useState<Partial<Record<SearchEntityType, SearchResult[]>>>({});
  const [typeCursors, setTypeCursors] = useState<Partial<Record<SearchEntityType, string | null>>>({});
  const [typeExhausted, setTypeExhausted] = useState<Partial<Record<SearchEntityType, boolean>>>({});
  const [loadingType, setLoadingType] = useState<SearchEntityType | null>(null);
  /** How many genres from the algorithm queue are mounted — grows on scroll, never all at once. */
  const [revealedGenreCount, setRevealedGenreCount] = useState(INITIAL_REVEALED_GENRES);
  const genreSentinelRef = useRef<HTMLDivElement | null>(null);
  const genreLoadLock = useRef(false);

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

    if (cursor) setLoadingMore(true);
    else {
      setLoading(true);
      // Clear before the new answer arrives — keeping the previous hits flashed
      // the last query's cards under a new search (open-thrash class).
      setResults([]);
      setGroups([]);
    }
    setError(null);

    try {
      const response = await runSearch({ q: query, types, cursor, signal: controller.signal });
      if (controller.signal.aborted) return;
      setResults((previous) => (cursor ? [...previous, ...response.results] : response.results));
      setGroups(response.groups);
      setNextCursor(response.nextCursor);
      setDegraded(response.degraded);
      if (!cursor) {
        setPrimaryTypes(response.primaryTypes ?? []);
        setExpandedTypes(new Set());
        setTypeExtras({});
        setTypeCursors({});
        setTypeExhausted({});
        setRevealedGenreCount(INITIAL_REVEALED_GENRES);
        genreLoadLock.current = false;
      }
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
      setPrimaryTypes([]);
      setNextCursor(null);
      setRevealedGenreCount(INITIAL_REVEALED_GENRES);
      setTypeExtras({});
      setTypeExhausted({});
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
   * Media strip above the typed lists: Shorts and image-bearing hits, still in the server's
   * relevance order (recommendation / viral), capped so it stays a highlight not a second page.
   */
  const topGridResults = useMemo(() => {
    if (!isDefaultView) return [];
    const media = results.filter((result) => {
      if (result.type === 'short') {
        const meta = result.meta as { posterPath?: unknown; videoPath?: unknown } | undefined;
        return Boolean(meta?.posterPath || meta?.videoPath);
      }
      return Boolean(result.thumbnail)
        && (result.type === 'post' || result.type === 'blog_post'
          || result.type === 'market_item' || result.type === 'accommodation' || result.type === 'event');
    });
    // Shorts lead the strip when the algorithm ranked them; otherwise keep score order.
    return [...media]
      .sort((a, b) => {
        const aShort = a.type === 'short' ? 1 : 0;
        const bShort = b.type === 'short' ? 1 : 0;
        if (aShort !== bShort) return bShort - aShort;
        return (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0);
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

  /**
   * Algorithm queue of genres to reveal on scroll. Primary types from the planner lead;
   * types already present in the first page follow; the fallback list fills the rest so
   * scroll can discover alojamentos / artigos / … without one mega response.
   */
  const genreQueue = useMemo(() => {
    if (activeTypes?.length) return [...activeTypes];
    const seen = new Set<SearchEntityType>();
    const order: SearchEntityType[] = [];
    const pushType = (type: SearchEntityType) => {
      if (seen.has(type)) return;
      seen.add(type);
      order.push(type);
    };
    for (const type of primaryTypes) pushType(type);
    for (const section of groups) {
      for (const id of section.ids) {
        const [type] = id.split(':') as [SearchEntityType, string];
        if (type) pushType(type);
      }
    }
    for (const row of results) pushType(row.type);
    for (const type of GENRE_FALLBACK_ORDER) pushType(type);
    return order;
  }, [activeTypes, primaryTypes, groups, results]);

  const resultsForType = useCallback((type: SearchEntityType): SearchResult[] => {
    const pulledOutKeys = new Set(topGridResults.map((result) => `${result.type}:${result.id}`));
    const list: SearchResult[] = [];
    const seen = new Set<string>();
    const push = (row: SearchResult) => {
      if (row.type !== type) return;
      const key = `${row.type}:${row.id}`;
      if (pulledOutKeys.has(key) || seen.has(row.id)) return;
      seen.add(row.id);
      list.push(row);
    };
    const source = isDefaultView ? results : visibleResults;
    for (const row of source) push(row);
    for (const row of typeExtras[type] ?? []) push(row);
    return list;
  }, [topGridResults, results, visibleResults, isDefaultView, typeExtras]);

  /** Only the genres already revealed by scroll — never the whole queue. */
  const revealedSections = useMemo(() => {
    const slice = genreQueue.slice(0, revealedGenreCount);
    return slice
      .map((type) => ({ type, results: resultsForType(type) }))
      .filter((section) => section.results.length > 0 || loadingType === section.type);
  }, [genreQueue, revealedGenreCount, resultsForType, loadingType]);

  /** Communities already in the answer — related-theme chips without a second search. */
  const communityHits = useMemo(
    () => results.filter((row) => row.type === 'community_group'),
    [results],
  );

  const mergeTypeResults = useCallback((type: SearchEntityType, incoming: SearchResult[]) => {
    const existingIds = new Set<string>();
    for (const row of results) {
      if (row.type === type) existingIds.add(row.id);
    }
    for (const row of typeExtras[type] ?? []) existingIds.add(row.id);
    const fresh = incoming.filter((row) => !existingIds.has(row.id));
    if (fresh.length > 0) {
      setTypeExtras((prev) => ({ ...prev, [type]: [...(prev[type] ?? []), ...fresh] }));
    }
    return fresh.length;
  }, [results, typeExtras]);

  const fetchGenrePage = useCallback(async (
    type: SearchEntityType,
    cursor: string | null,
  ): Promise<{ fresh: number; nextCursor: string | null }> => {
    const query = urlQuery.trim();
    if (query.length < SEARCH_MIN_QUERY_LENGTH) return { fresh: 0, nextCursor: null };
    const response = await runSearch({
      q: query,
      types: [type],
      cursor,
      limit: SECTION_PREVIEW,
    });
    const fresh = mergeTypeResults(type, response.results);
    setTypeCursors((prev) => ({ ...prev, [type]: response.nextCursor }));
    if (!response.nextCursor && fresh === 0) {
      setTypeExhausted((prev) => ({ ...prev, [type]: true }));
    }
    return { fresh, nextCursor: response.nextCursor };
  }, [urlQuery, mergeTypeResults]);

  /** Scroll hit: open the next genre slot and fetch it if the seed page had none. */
  const revealNextGenre = useCallback(async () => {
    if (genreLoadLock.current) return;
    if (revealedGenreCount >= genreQueue.length) return;

    const nextType = genreQueue[revealedGenreCount];
    if (!nextType) return;

    genreLoadLock.current = true;
    setRevealedGenreCount((count) => count + 1);

    const alreadyHas = resultsForType(nextType).length > 0 || typeExhausted[nextType];
    if (alreadyHas) {
      genreLoadLock.current = false;
      return;
    }

    setLoadingType(nextType);
    try {
      await fetchGenrePage(nextType, null);
    } catch {
      setTypeExhausted((prev) => ({ ...prev, [nextType]: true }));
    } finally {
      setLoadingType(null);
      genreLoadLock.current = false;
    }
  }, [revealedGenreCount, genreQueue, resultsForType, typeExhausted, fetchGenrePage]);

  // First genre after a fresh search: if the seed page had no rows for it, fetch that genre alone.
  useEffect(() => {
    if (loading || urlQuery.trim().length < SEARCH_MIN_QUERY_LENGTH) return;
    const first = genreQueue[0];
    if (!first || revealedGenreCount < 1) return;
    if (resultsForType(first).length > 0 || typeExhausted[first] || loadingType === first) return;
    if (genreLoadLock.current) return;
    genreLoadLock.current = true;
    setLoadingType(first);
    void fetchGenrePage(first, null)
      .catch(() => setTypeExhausted((prev) => ({ ...prev, [first]: true })))
      .finally(() => {
        setLoadingType(null);
        genreLoadLock.current = false;
      });
    // Only when the seed page / queue settles for a new query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlQuery, primaryTypes, loading]);

  // Durable genre sentinel — rebinding on every revealedGenreCount remounted the
  // observer and chained empty-genre walks on open (search thrash).
  const revealNextGenreRef = useRef(revealNextGenre);
  revealNextGenreRef.current = revealNextGenre;
  const genreRevealDone = revealedGenreCount >= genreQueue.length;
  useEffect(() => {
    const node = genreSentinelRef.current;
    if (!node || genreRevealDone || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) void revealNextGenreRef.current();
      },
      { root: null, rootMargin: '240px 0px', threshold: 0 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [genreRevealDone, urlQuery]);

  // Empty genre (fetched, nothing found): one quiet step so scroll isn't stuck
  // on a blank slot — latch prevents a burst of walks in one paint.
  const emptyGenreWalkLatched = useRef(false);
  useEffect(() => {
    if (genreLoadLock.current || loadingType) {
      emptyGenreWalkLatched.current = false;
      return;
    }
    if (revealedGenreCount >= genreQueue.length) return;
    const latest = genreQueue[revealedGenreCount - 1];
    if (!latest || !typeExhausted[latest]) return;
    if (resultsForType(latest).length > 0) return;
    if (emptyGenreWalkLatched.current) return;
    emptyGenreWalkLatched.current = true;
    void revealNextGenreRef.current();
  }, [revealedGenreCount, typeExhausted, loadingType, genreQueue, resultsForType]);

  const expandTypeSection = useCallback(async (type: SearchEntityType) => {
    const alreadyExpanded = expandedTypes.has(type);
    if (!alreadyExpanded) {
      setExpandedTypes((prev) => new Set(prev).add(type));
    }

    const cursor = alreadyExpanded ? (typeCursors[type] ?? null) : null;
    if (alreadyExpanded && !cursor) return;

    setLoadingType(type);
    try {
      await fetchGenrePage(type, cursor);
    } catch {
      // Section keeps what it already shows; a failed expand is not a page-level error.
    } finally {
      setLoadingType(null);
    }
  }, [expandedTypes, typeCursors, fetchGenrePage]);

  const hasQuery = urlQuery.trim().length >= SEARCH_MIN_QUERY_LENGTH;

  // Accompany batch only for genres already on screen — not the whole unrevealed queue.
  const personIds = useMemo(
    () => revealedSections.flatMap((section) => section.results.flatMap((result) => {
      if (result.type === 'profile') return [result.id];
      if (result.type === 'business' && result.author) return [result.author.id];
      return [];
    })),
    [revealedSections],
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
            Enter, the keyboard's search key, or the lupa at the end of the field (once typing), runs
            the search; the page's name is the bar's heading for screen readers. */}
        <header className="ui-bar search-bar">
          <button type="button" className="ui-control" onClick={goBack} aria-label={t('back') || 'Voltar'}>
            <ArrowLeft size={20} />
          </button>
          <h1 className="sr-only">{t('search')}</h1>
          <div className="relative min-w-0 flex-1 md:w-auto">
            <SearchField
              variant="filled"
              value={inputValue}
              onValueChange={(value) => {
                setInputValue(value);
                setSuggestOpen(true);
              }}
              onSubmit={() => {
                setSuggestOpen(false);
                submit(inputValue);
              }}
              submitLabel={t('search')}
              placeholder={t('searchPlaceholder')}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  setSuggestOpen(false);
                  submit(inputValue);
                }
                if (event.key === 'Escape') setSuggestOpen(false);
              }}
              onFocus={() => setSuggestOpen(true)}
              onBlur={() => { window.setTimeout(() => setSuggestOpen(false), 120); }}
              enterKeyHint="search"
              aria-label={t('search')}
              autoFocus
              wrapperClassName="w-full"
            />
            {suggestOpen && suggestions.length > 0 && (
              <ul
                role="listbox"
                aria-label={t('search')}
                className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 max-h-72 overflow-auto rounded-xl border border-[#34353A] bg-[#131315] py-1 shadow-lg"
              >
                {suggestions.slice(0, 8).map((item) => (
                  <li key={`${item.type}:${item.id}`}>
                    <Link
                      to={item.link}
                      role="option"
                      className="flex items-center gap-3 px-3 py-2 text-sm text-white hover:bg-[#1a1a1c]"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => setSuggestOpen(false)}
                    >
                      {item.thumbnail ? (
                        <img src={mediaSrc(item.thumbnail)} alt="" className="h-8 w-8 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0A0A0B] text-[#818384]">
                          <SearchIcon size={14} />
                        </span>
                      )}
                      <span className="min-w-0 truncate font-semibold">{item.title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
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
            // Recommended people / communities / themes sit above the grid when cadence allows —
            // ranking is Worker-queued (`/api/rec/suggest`), never a fresh direct RPC.
            <>
              <SearchDiscoveryRails viewerId={session?.user?.id} />
              <ShortsBrowseGrid
                enabled={Boolean(session)}
                // The Explore grid carries sponsored tiles (HIMMIH Ads, placement EXPLORE).
                sponsored
                emptyMessage={t('noShortsYet') || 'Ainda não há Shorts para mostrar.'}
                endMessage={t('noMoreShorts') || 'Viste todos os Shorts por agora.'}
              />
            </>
          ) : results.length === 0 ? (
            <>
              <SearchRelatedThemes query={urlQuery} />
              <SearchDiscoveryRails viewerId={session?.user?.id} />
              <UiEmptyState
                icon={<SearchIcon size={26} />}
                title={`${t('noResultsFor')} "${urlQuery}"`}
                desc={t('tryDifferentKeywords')}
              />
            </>
          ) : (
            <>
              {searchAd && (
                <CompactAdCard key={searchAd.slotKey} choice={searchAd} viewerId={session?.user?.id ?? null} />
              )}

              <SearchRelatedThemes query={urlQuery} communities={communityHits} />
              <SearchDiscoveryRails viewerId={session?.user?.id} />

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

              {revealedSections.map((section, sectionIndex) => {
                const expanded = expandedTypes.has(section.type);
                const visible = expanded
                  ? section.results
                  : section.results.slice(0, SECTION_PREVIEW);
                const hasLocalMore = !expanded && section.results.length > SECTION_PREVIEW;
                const hasRemoteMore = Boolean(typeCursors[section.type]);
                const exhausted = Boolean(typeExhausted[section.type]);
                const showSeeMore = section.results.length > 0
                  && !exhausted
                  && (hasLocalMore || hasRemoteMore || !expanded);
                const label = t(TYPE_LABEL_KEYS[section.type]) || TYPE_LABEL_KEYS[section.type];
                // Soft enrich: after the first genre, more recommended rails appear as the
                // reader scrolls — no processing ring, just content when cadence allows.
                const showMidScrollRails = sectionIndex === 0 && revealedSections.length >= 1;

                return (
                  <Fragment key={section.type}>
                    <section>
                      <h2 className="ui-list-heading">{label}</h2>
                      <div className="ui-card">
                        {section.results.length === 0 && loadingType === section.type ? (
                          // Quiet placeholder while the next genre page arrives — never a spin ring.
                          <div className="ui-list-row content-skeleton-row" aria-busy="true" aria-hidden="true">
                            <Skeleton className="size-11 shrink-0" />
                            <div className="ui-list-main">
                              <Skeleton className="h-4 w-2/3" />
                              <Skeleton className="h-3 w-1/2" />
                            </div>
                          </div>
                        ) : (
                          visible.map((result) => (
                            <ResultRow
                              key={`${result.type}-${result.id}`}
                              result={result}
                              onOpen={trackOpen}
                              t={t}
                              awaitingAccompany={awaitingAccompany}
                            />
                          ))
                        )}
                      </div>
                      {showSeeMore && (
                        <button
                          type="button"
                          disabled={loadingType === section.type}
                          onClick={() => void expandTypeSection(section.type)}
                          className="ui-pill ui-pill--keep-label mt-2 w-full"
                        >
                          {t('seeMore') || 'Ver mais'}
                        </button>
                      )}
                    </section>
                    {showMidScrollRails && (
                      <div className="py-2">
                        <SearchDiscoveryRails viewerId={session?.user?.id} />
                      </div>
                    )}
                  </Fragment>
                );
              })}

              {/* Sentinel: next genres mount only when the reader scrolls here — no ring. */}
              {revealedGenreCount < genreQueue.length && (
                <div
                  ref={genreSentinelRef}
                  className="h-8"
                  aria-hidden="true"
                />
              )}

              {/* Narrowed category tabs can still page a mixed list. */}
              {!isDefaultView && nextCursor && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void execute(urlQuery.trim(), activeTypes, nextCursor)}
                  className="ui-pill ui-pill--keep-label w-full"
                >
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
        <Avatar src={result.thumbnail} userId={result.id} className="h-full w-full object-cover" />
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
  const { language } = useLanguage();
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
          <span className="ui-list-desc">{formatShortCount(members, language)} {t('members')}</span>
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
  const { language } = useLanguage();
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
      ? { icon: Eye, value: formatShortCount(result.metrics.views, language) }
      : null)
    : primaryMetric(result, language);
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
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-sm bg-black/55 px-1.5 py-0.5 text-xs font-normal text-white">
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
