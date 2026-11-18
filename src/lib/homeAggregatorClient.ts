/**
 * Client of the Home aggregator (worker/feed/): one request for the whole Home page.
 *
 * The server decides who is served (HOME_AGGREGATOR and its rollout share); this module
 * learns it from the answers, exactly like lib/engagementPipeline.ts does for telemetry:
 *
 *   200  served — and remembered for an hour, so the strips around the feed stop asking for
 *        their own data on the next open (they are seeded from this answer instead)
 *   404  AGGREGATOR_OFF — today's requests, and ask again in ten minutes
 *   429 / 5xx / network / no answer within HOME_PAGE_TIMEOUT_MS — today's requests for THIS
 *        load; the next load asks again
 *
 * The memory lives in localStorage because the strips mount before the feed's first answer
 * arrives: without it, every first open after a page load would still fire their requests.
 * Wrapped in try/catch throughout — storage can be absent or throw. When the memory has nothing
 * to say (the first open, or the first after an hour), the strips wait for the feed's own first
 * answer instead (beginHomeFirstPage / settleHomeFirstPage / homeStripsVerdict below).
 *
 * All of it belongs to the account signed in — the server decides per account who is served —
 * so AuthContext forgets it on sign-out and on an account switch (resetHomeAggregator).
 */

import type { FeedOverlayAnswer } from './feedOverlay';
import { parseJourneyViewerState, type JourneyViewerAnswer } from './journeyViewerState';
import { platformUrl } from './platform';

export const HOME_PAGE_ROUTE = '/api/home/page';
const STORAGE_KEY = 'himmih.home.aggregator';
/** How long a "served" or "off" answer is trusted across page loads. */
export const AGGREGATOR_MEMORY_MS = 60 * 60_000;
export const AGGREGATOR_OFF_RECHECK_MS = 10 * 60_000;
/**
 * The longest a page may take, body included, before it is "unavailable" and the Feed and the
 * strips ask the way they did before the aggregator. A healthy page takes well under two
 * seconds (docs/runbooks/home-aggregator.md); without a limit a request that never answered left
 * the Feed on its skeleton, and the strips waiting for it, for as long as the tab stayed open.
 */
export const HOME_PAGE_TIMEOUT_MS = 6_000;
/**
 * The oldest a page can be when it arrives — assembled that long before, whatever happened since:
 * the Worker answers a viewer from its colo copy for ten seconds (worker/feed/api.ts
 * RESPONSE_CACHE_SECONDS), each answer with ten more for the browser's own cache, and the request
 * itself may take HOME_PAGE_TIMEOUT_MS.
 */
export const HOME_PAGE_MAX_AGE_MS = 2 * 10_000 + HOME_PAGE_TIMEOUT_MS;

export type AggregatorState = 'unknown' | 'serving' | 'off';

export interface HomeShortRow { id: string; [column: string]: unknown }

export interface HomePagePayload {
  cursor: string | null;
  page: {
    posts: Record<string, unknown>[];
    turismo: Record<string, unknown>[];
    journeys: Record<string, unknown>[];
    events: Record<string, unknown>[];
    help: Record<string, unknown>[];
  };
  overlay: {
    stamped: string[]; reposted: string[]; saved: string[]; blocked: string[]; order: string[]; story_order: string[];
    /** The viewer's state on the page's journey cards, when the Worker carried it (worker/feed/aggregator.ts). */
    journeys?: { stamped: string[]; reposted: string[]; saved: string[] };
  };
  stories: Array<Record<string, unknown> & { id: string; user_id: string }>;
  /**
   * The row's playback tokens, in the mint route's own shape: the playback pair, and — from a
   * Worker that mints them — the day-long poster pair (`p_exp`/`p_sig`, lifetime `poster_ttl`)
   * and the Short's rendition list. Everything beyond `exp`/`sig` is optional, so an older
   * Worker's payload still validates; lib/shortsClient.ts stamps the lifetimes on receipt.
   */
  shorts: {
    rows: HomeShortRow[];
    tokens: Record<string, { exp: number; sig: string; p_exp?: number; p_sig?: string; renditions?: unknown }>;
    ttl: number;
    poster_ttl?: number;
  };
  reasons: Record<string, string>;
  personalized: boolean;
  generatedAt: string;
}

let memory: { state: AggregatorState; until: number } | null = null;

function readStorage(): { state: AggregatorState; until: number } | null {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { state?: unknown; until?: unknown };
    if ((parsed.state === 'serving' || parsed.state === 'off') && typeof parsed.until === 'number') {
      return { state: parsed.state, until: parsed.until };
    }
  } catch { /* no storage, or not ours */ }
  return null;
}

function remember(state: AggregatorState, ttlMs: number, now: number): void {
  memory = { state, until: now + ttlMs };
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch { /* best effort */ }
}

/** What the last answer said, if it is still worth trusting. */
export function homeAggregatorState(now: number = Date.now()): AggregatorState {
  const current = memory ?? readStorage();
  if (!current || current.until <= now) return 'unknown';
  memory = current;
  return current.state;
}

/*
 * ── The feed's first page, as the strips see it ─────────────────────────────────────────────
 *
 * The memory above only knows what the LAST answer said. On the first open after it expired
 * (an hour), it says "unknown", and the strips used to fetch their own data at once — in
 * parallel with the very aggregator request that was about to bring it to them. So the feed also
 * announces each first page it loads: "pending" when it starts, then what the aggregator said
 * for it. The strips (hooks/useHomeStripsGate.ts) wait for that answer instead of guessing:
 *
 *   served                    their queries were seeded with it: they ask for nothing
 *   off / unavailable         they fetch on their own, exactly as before the aggregator
 *   skipped                   the feed did not ask the aggregator this time (feed sessions, the
 *                             read routes switched off, or the aggregator remembered "off"):
 *                             nothing is coming, so they fetch on their own
 *   pending                   it depends on what is known about the aggregator:
 *     - it serves (the last first page was served, or "serving" is remembered): they HOLD for the
 *       page, as long as it may take (HOME_PAGE_TIMEOUT_MS) — it brings everything they would
 *       ask for, so asking in parallel only ever made requests whose answers were thrown away.
 *       fetchHomePage's own timeout settles a page that never answers as "unavailable", and only
 *       then do they ask (or when the hold runs out, whatever else kept the page pending).
 *     - nothing is known (the first open, or the first after the memory expired): they WAIT, up
 *       to HOME_STRIPS_WAIT_MS, then fetch on their own — the aggregator may be off for this
 *       account and slow to say so, and they used to fetch at once here.
 *     - the page cannot seed them (remembered "off": the feed will not ask), or they are already
 *       fetching on their own because the last first page said off / unavailable / skipped: they
 *       go on as they are. Holding them would switch their queries off and on again, and switching
 *       a stale query back on refetches it — every strip request, again, on every pull to
 *       refresh, while the aggregator is off or failing.
 *
 * Every first page gets a new epoch, and only the answer to the LATEST one counts: an older
 * request that lands late can neither release nor hold the strips, nor seed them
 * (isLatestHomeFirstPage) — it was assembled before the newer one, perhaps before a block.
 */
export type HomeFirstPagePhase = 'none' | 'pending' | 'served' | 'off' | 'unavailable' | 'skipped';
export interface HomeFirstPageAnswer { epoch: number; phase: HomeFirstPagePhase; at: number }
type SettledPhase = Exclude<HomeFirstPagePhase, 'none' | 'pending'>;

const NO_FIRST_PAGE: HomeFirstPageAnswer = { epoch: 0, phase: 'none', at: 0 };
let firstPage: HomeFirstPageAnswer = NO_FIRST_PAGE;
/** What the last first page of this page lifetime that WAS settled said (null: none yet). */
let lastSettled: SettledPhase | null = null;
const firstPageListeners = new Set<() => void>();

function publishFirstPage(next: HomeFirstPageAnswer): void {
  firstPage = next;
  firstPageListeners.forEach((listener) => {
    try { listener(); } catch { /* a listener never breaks the feed */ }
  });
}

/** The feed starts loading its first page. Returns the epoch to settle it with. */
export function beginHomeFirstPage(now: number = Date.now()): number {
  const epoch = firstPage.epoch + 1;
  publishFirstPage({ epoch, phase: 'pending', at: now });
  return epoch;
}

/**
 * The first page's request to the aggregator leaves now — perhaps a while after the page began,
 * behind the feed's own requests (hooks/useHomeFeed.ts). A strip holding for it counts the page's
 * HOME_PAGE_TIMEOUT_MS from here, as the request's own timeout does (hooks/useHomeStripsGate.ts),
 * so the hold never runs out while the page may still come to seed it.
 */
export function homeFirstPageSent(epoch: number, now: number = Date.now()): void {
  if (!isLatestHomeFirstPage(epoch)) return;
  publishFirstPage({ epoch, phase: 'pending', at: now });
}

/**
 * Whether the answer to `epoch` may seed the strips (hooks/useHomeFeed.ts seedHomeStrips): only
 * while it is the latest first page and nothing has settled it. A first page a newer one replaced
 * (a pull to refresh, the "back to the top" button, a head check on reconnect) lands late with
 * what the server knew before — stories, their order and a block answer from before a block.
 */
export function isLatestHomeFirstPage(epoch: number): boolean {
  return epoch === firstPage.epoch && firstPage.phase === 'pending';
}

/**
 * What the aggregator said for that first page. Settled once: a second settle of the same epoch,
 * or a settle of an epoch a newer first page has replaced, changes nothing. For "served", call
 * this AFTER the strips' queries were seeded, so a strip released by it finds its data in place.
 */
export function settleHomeFirstPage(
  epoch: number,
  phase: SettledPhase,
  now: number = Date.now(),
): void {
  if (epoch !== firstPage.epoch || firstPage.phase !== 'pending') return;
  lastSettled = phase;
  publishFirstPage({ epoch, phase, at: now });
}

/** The latest first page's answer. Stable between changes (a useSyncExternalStore snapshot). */
export function homeFirstPageAnswer(): HomeFirstPageAnswer {
  return firstPage;
}

export function subscribeHomeFirstPage(listener: () => void): () => void {
  firstPageListeners.add(listener);
  return () => { firstPageListeners.delete(listener); };
}

/**
 * What a strip around the feed should do right now:
 *   'seeded' — the aggregator feeds it: it asks for nothing
 *   'fetch'  — it asks for its own data, exactly as before the aggregator existed
 *   'hold'   — a page the aggregator is known to serve is on its way: it asks for nothing until
 *              that page is settled, for as long as a page may take (HOME_PAGE_TIMEOUT_MS)
 *   'wait'   — an answer may be on its way: hold, up to the strips' deadline, then fetch
 */
export type HomeStripsVerdict = 'seeded' | 'fetch' | 'hold' | 'wait';

export function homeStripsVerdict(now: number = Date.now()): HomeStripsVerdict {
  const answer = firstPage;
  switch (answer.phase) {
    case 'pending': {
      // Not when nothing can come for the strips (the feed does not ask an aggregator remembered
      // "off"), nor when they are fetching on their own since the last first page: they go on as
      // they are, and a page that IS served still seeds them — its answer wins over anything of
      // theirs in flight (hooks/useHomeFeed.ts seedHomeStrips).
      const state = homeAggregatorState(now);
      if (state === 'off' || (lastSettled !== null && lastSettled !== 'served')) return 'fetch';
      return lastSettled === 'served' || state === 'serving' ? 'hold' : 'wait';
    }
    case 'off':
    case 'unavailable':
    case 'skipped':
      return 'fetch';
    case 'served':
      // Trusted as long as a served answer is remembered; after that, like no answer at all.
      if (now - answer.at < AGGREGATOR_MEMORY_MS) return 'seeded';
      break;
    case 'none':
      break;
  }
  // No first page asked for in this page lifetime yet (the strip mounted before the feed's first
  // request began, or the feed is held in memory and asks for nothing): the memory decides.
  const state = homeAggregatorState(now);
  if (state === 'off') return 'fetch';
  if (state === 'serving') return 'seeded';
  return 'wait';
}

/**
 * Forgets everything above — the memory, on this device too, and what the first pages said. On
 * sign-out and on an account switch (lib/AuthContext.tsx): the next account may not be served.
 *
 * The epoch keeps counting: a first page of the account that left, still in flight, must never
 * match one of the next account's, or its answer would settle — and seed — the new one's strips.
 */
export function resetHomeAggregator(): void {
  memory = null;
  lastSettled = null;
  try { globalThis.localStorage?.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  publishFirstPage({ ...NO_FIRST_PAGE, epoch: firstPage.epoch });
}

export type HomePageOutcome =
  | { kind: 'served'; payload: HomePagePayload }
  | { kind: 'off' }
  | { kind: 'unavailable' };

export interface HomeTransport { fetch: typeof fetch; now: () => number }

function isIdList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === 'string');
}

function isStoryRow(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  // An author the block answer cannot name ('' included) is an author nobody checked.
  return typeof row.id === 'string' && typeof row.user_id === 'string' && row.user_id.length > 0;
}

function isShortRow(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  // An author that is neither named nor absent is a malformed row. A row with no author is valid
  // here, and left out where it would be drawn (hooks/useHomeFeed.ts seedHomeStrips): no block
  // answer can cover it.
  return typeof row.id === 'string' && row.id.length > 0
    && (row.author_user_id === undefined || row.author_user_id === null || typeof row.author_user_id === 'string');
}

/**
 * The per-viewer half is validated POSITIVELY: the feed and the strips take it as the truth (the
 * stories strip draws what `stories` and `story_order` carry, and takes `blocked` as its block
 * answer), so a missing or malformed list must never read as "nobody is blocked". Anything else
 * is "unavailable", and everything is asked the way it was before the aggregator.
 */
function isPayload(value: unknown): value is HomePagePayload {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  const page = v.page as Record<string, unknown> | undefined;
  const overlay = v.overlay as Record<string, unknown> | undefined;
  const shorts = v.shorts as Record<string, unknown> | undefined;
  return !!page && Array.isArray(page.posts) && Array.isArray(page.turismo) && Array.isArray(page.journeys)
    && Array.isArray(page.events) && Array.isArray(page.help)
    && !!overlay && isIdList(overlay.order) && isIdList(overlay.story_order) && isIdList(overlay.blocked)
    && isIdList(overlay.stamped) && isIdList(overlay.reposted) && isIdList(overlay.saved)
    && Array.isArray(v.stories) && v.stories.every(isStoryRow)
    && !!shorts && Array.isArray(shorts.rows) && shorts.rows.every(isShortRow) && !!shorts.tokens && typeof shorts.tokens === 'object'
    && (v.cursor === null || typeof v.cursor === 'string');
}

/**
 * The Worker sometimes answers page-0 leaf failure with HTTP 200 and every list empty
 * (`X-Home-Degraded: empty`) so a busy Home does not become HOME_BUSY. That body is not a
 * feed: taking it as "served" left the centre column blank with no skeleton and no retry
 * (status became ready on an empty page). Treat it as unavailable so today's direct reads run.
 */
export function isEmptyDegradedHomePage(payload: HomePagePayload): boolean {
  const { posts, turismo, journeys, events, help } = payload.page;
  return posts.length === 0 && turismo.length === 0 && journeys.length === 0
    && events.length === 0 && help.length === 0
    && payload.stories.length === 0;
}

/**
 * One page. `cursor` is the opaque cursor the previous page returned (null for the first page);
 * `excludeShorts` are Shorts already shown this session, so the row rotates.
 */
export async function fetchHomePage(
  token: string,
  cursor: string | null,
  excludeShorts: readonly string[],
  transport: HomeTransport,
): Promise<HomePageOutcome> {
  const params = new URLSearchParams();
  if (cursor) params.set('cursor', cursor);
  if (excludeShorts.length > 0) params.set('exclude', excludeShorts.slice(0, 60).join(','));
  const query = params.toString();
  // The body too: a response whose headers came and whose body never ends is no answer either.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HOME_PAGE_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await transport.fetch(platformUrl(`${HOME_PAGE_ROUTE}${query ? `?${query}` : ''}`), {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
    } catch {
      return { kind: 'unavailable' };
    }
    const now = transport.now();
    if (response.status === 404 || response.status === 405) {
      remember('off', AGGREGATOR_OFF_RECHECK_MS, now);
      return { kind: 'off' };
    }
    if (!response.ok) return { kind: 'unavailable' };
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { kind: 'unavailable' };
    }
    if (!isPayload(body)) return { kind: 'unavailable' };
    const degraded = response.headers.get('X-Home-Degraded');
    // Empty 200 from a failed lite assemble, or a first page with nothing in it at all.
    if (degraded === 'empty' || (!cursor && isEmptyDegradedHomePage(body))) {
      return { kind: 'unavailable' };
    }
    remember('serving', AGGREGATOR_MEMORY_MS, now);
    return { kind: 'served', payload: body };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The viewer's state on the page's journey cards, as the aggregator carried it — or null when it
 * did not (an older Worker, migration 20261009271000 not applied) or not in a shape to trust: the
 * Feed then asks journey_viewer_state once for the page. Kept to the ids asked about. The live
 * counters are not here: the Worker laid them on the journey rows themselves.
 */
export function journeyAnswerOf(payload: HomePagePayload, askedIds: readonly string[]): JourneyViewerAnswer | null {
  const carried: unknown = payload.overlay.journeys;
  if (carried === undefined || carried === null) return null;
  try {
    return parseJourneyViewerState(carried, askedIds);
  } catch {
    return null;
  }
}

/** The aggregator's overlay as the feed's overlay answer (lib/feedOverlay.ts). */
export function overlayAnswerOf(payload: HomePagePayload): FeedOverlayAnswer {
  return {
    stamped: payload.overlay.stamped,
    reposted: payload.overlay.reposted,
    saved: payload.overlay.saved,
    blocked: payload.overlay.blocked,
    order: payload.overlay.order.length > 0 ? payload.overlay.order : null,
    storyOrder: payload.overlay.story_order.length > 0 ? payload.overlay.story_order : null,
  };
}
