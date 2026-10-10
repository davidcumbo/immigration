/**
 * Client of the Home aggregator (worker/feed/): one request for the whole Home page.
 *
 * The server decides who is served (HOME_AGGREGATOR and its rollout share); this module
 * learns it from the answers, exactly like lib/engagementPipeline.ts does for telemetry:
 *
 *   200  served — and remembered for an hour, so the strips around the feed stop asking for
 *        their own data on the next open (they are seeded from this answer instead)
 *   404  AGGREGATOR_OFF — today's requests, and ask again in ten minutes
 *   429 / 5xx / network — today's requests for THIS load; the next load asks again
 *
 * The memory lives in localStorage because the strips mount before the feed's first answer
 * arrives: without it, every first open after a page load would still fire their requests.
 * Wrapped in try/catch throughout — storage can be absent or throw. When the memory has nothing
 * to say (the first open, or the first after an hour), the strips wait for the feed's own first
 * answer instead (beginHomeFirstPage / settleHomeFirstPage / homeStripsVerdict below).
 */

import type { FeedOverlayAnswer } from './feedOverlay';
import { parseJourneyViewerState, type JourneyViewerAnswer } from './journeyViewerState';

export const HOME_PAGE_ROUTE = '/api/home/page';
const STORAGE_KEY = 'himmih.home.aggregator';
/** How long a "served" or "off" answer is trusted across page loads. */
export const AGGREGATOR_MEMORY_MS = 60 * 60_000;
export const AGGREGATOR_OFF_RECHECK_MS = 10 * 60_000;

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
  shorts: { rows: HomeShortRow[]; tokens: Record<string, { exp: number; sig: string }>; ttl: number };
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

/** The strips around the feed ask for nothing of their own while the aggregator feeds them. */
export function homeAggregatorFeedsStrips(now: number = Date.now()): boolean {
  return homeAggregatorState(now) === 'serving';
}

/*
 * ── The feed's first page, as the strips see it ─────────────────────────────────────────────
 *
 * The memory above only knows what the LAST answer said. On the first open after it expired
 * (an hour), it says "unknown", and the strips used to fetch their own data at once — in
 * parallel with the very aggregator request that was about to bring it to them. So the feed also
 * announces each first page it loads: "pending" when it starts, then what the aggregator said
 * for it. The strips (hooks/useHomeStripsGate.ts) wait for that answer, briefly, instead of
 * guessing:
 *
 *   served                    their queries were seeded with it: they ask for nothing
 *   off / unavailable         they fetch on their own, exactly as before the aggregator
 *   skipped                   the feed did not ask the aggregator this time (feed sessions, the
 *                             read routes switched off, or the aggregator remembered "off"):
 *                             nothing is coming, so they fetch on their own
 *   pending                   they wait — up to HOME_STRIPS_WAIT_MS, then fetch on their own —
 *                             unless the page cannot seed them (remembered "off": the feed will
 *                             not ask) or they are already fetching on their own because the last
 *                             first page said off / unavailable / skipped: then they go on as they
 *                             are. Holding them would switch their queries off and on again, and
 *                             switching a stale query back on refetches it — every strip request,
 *                             again, on every pull to refresh, while the aggregator is off or failing.
 *
 * Every first page gets a new epoch, and only the answer to the LATEST one counts: an older
 * request that lands late can neither release nor hold the strips.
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
 *   'wait'   — an answer is on its way (or may be): hold, up to the strips' deadline
 */
export type HomeStripsVerdict = 'seeded' | 'fetch' | 'wait';

export function homeStripsVerdict(now: number = Date.now()): HomeStripsVerdict {
  const answer = firstPage;
  switch (answer.phase) {
    case 'pending':
      // Not when nothing can come for the strips (the feed does not ask an aggregator remembered
      // "off"), nor when they are fetching on their own since the last first page: they go on as
      // they are, and a page that IS served still seeds them — its answer wins over anything of
      // theirs in flight (hooks/useHomeFeed.ts seedHomeStrips).
      if (homeAggregatorState(now) === 'off' || (lastSettled !== null && lastSettled !== 'served')) return 'fetch';
      return 'wait';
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

/** Test-only. */
export function resetHomeAggregator(): void {
  memory = null;
  firstPage = NO_FIRST_PAGE;
  lastSettled = null;
  try { globalThis.localStorage?.removeItem(STORAGE_KEY); } catch { /* ignore */ }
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
  return typeof row.id === 'string' && typeof row.user_id === 'string';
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
    && !!shorts && Array.isArray(shorts.rows) && !!shorts.tokens && typeof shorts.tokens === 'object'
    && (v.cursor === null || typeof v.cursor === 'string');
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
  let response: Response;
  try {
    response = await transport.fetch(`${HOME_PAGE_ROUTE}${query ? `?${query}` : ''}`, {
      headers: { Authorization: `Bearer ${token}` },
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
  remember('serving', AGGREGATOR_MEMORY_MS, now);
  return { kind: 'served', payload: body };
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
