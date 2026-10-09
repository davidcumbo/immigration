import type { QueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { isMissingRpc } from './rpcFallback';
import { queryKeys, type ViewerId } from './queryKeys';
import { sensitiveQueryOptions } from './queryOptions';
import type { FeedOverlay } from './feedOverlay';

/**
 * The viewer's own state on journey cards — which of them they stamped, reposted and saved — and
 * the cards' live counters, for a WHOLE PAGE of journeys in one request.
 *
 * WHY. Every journey card (components/TurismoJourneyFeedCard.tsx) used to read its own state when
 * it mounted: three reads straight from the browser — turismo_journey_stamps,
 * turismo_journey_reposts, saved_items — plus a fourth for its counters on a profile page. That is
 * 3N requests for N cards on the Home and 4N on a profile; pg_stat_statements counted ~6 600 of
 * each of the three shapes in 37 days (2026-10-09). Now the PAGE asks, once:
 *
 *   - the Home: the aggregator's one overlay call carries it (feed_page_overlay with the page's
 *     journey ids, worker/feed/aggregator.ts) — no request of its own. When it is not carried
 *     (the aggregator off or failed, an older Worker, the migration not applied): ONE
 *     journey_viewer_state call for the page (hooks/useHomeFeed.ts).
 *   - a profile's journey tab: ONE journey_viewer_state call for the list (pages/ProfilePage.tsx).
 *
 * The cards draw what the page hands them (isStamped / isReposted / isSaved and the counters) and
 * ask for nothing. A toggle writes its new state back to wherever the page keeps it
 * (writeJourneyState), so a card drawn again later — the Home after a visit to the journey, the
 * tab opened again — shows the toggle, not the state from before it.
 *
 * Until migration 20261009271000 is applied, journey_viewer_state answers PGRST202: the state is
 * then read from the three tables ONCE per page (one `.in()` each) — the reads each card used to
 * make on its own, batched — and the counters stay the ones the page's rows carry.
 */

/** journey_viewer_state refuses more than 200 ids (it never cuts a list); a call sends at most this many. */
export const JOURNEY_STATE_BATCH_MAX = 100;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface JourneyCounts {
  likes: number;
  comments: number;
  reposts: number;
}

/** What one answer says about the ids it was asked: the viewer's flags, and the live counters. */
export interface JourneyViewerAnswer {
  stamped: string[];
  reposted: string[];
  saved: string[];
  /** By journey id. Empty when the answer carried none (the table fallback, the aggregator). */
  counts: Map<string, JourneyCounts>;
}

/** What a page keeps: the answers so far, and which ids they covered. Never persisted. */
export interface JourneyStateSets {
  stamped: Set<string>;
  reposted: Set<string>;
  saved: Set<string>;
  counts: Map<string, JourneyCounts>;
  covered: Set<string>;
}

/** The fields a journey card reads; what applyJourneyState writes onto a page's items. */
export interface JourneyCardState {
  isStamped?: boolean;
  isReposted?: boolean;
  isSaved?: boolean;
  likes?: number;
  comments?: number;
  reposts?: number;
}

/** A toggle's new state for one journey, as the card now shows it. */
export interface JourneyStatePatch {
  stamped?: boolean;
  reposted?: boolean;
  saved?: boolean;
  counts?: JourneyCounts;
}

const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** The ids worth asking about: uuids only (anything else would fail the whole call), each once. */
export function journeyIdsForState(ids: readonly unknown[]): string[] {
  return Array.from(new Set(ids.filter((id): id is string => typeof id === 'string' && UUID_RE.test(id))));
}

/**
 * Reads an answer POSITIVELY: an object whose three lists are lists of strings and whose
 * counters (when present) are well-formed. Anything else throws — a malformed answer must never
 * read as "stamped nothing". Kept to the ids asked about, as the SQL answers.
 */
export function parseJourneyViewerState(data: unknown, askedIds: readonly string[]): JourneyViewerAnswer {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('journey_viewer_state returned an unexpected payload');
  }
  const row = data as Record<string, unknown>;
  if (!isStringList(row.stamped) || !isStringList(row.reposted) || !isStringList(row.saved)) {
    throw new Error('journey_viewer_state returned an unexpected payload');
  }
  if (row.counts !== undefined && !Array.isArray(row.counts)) {
    throw new Error('journey_viewer_state returned unexpected counters');
  }
  const asked = new Set(askedIds);
  const only = (ids: string[]) => Array.from(new Set(ids.filter((id) => asked.has(id))));
  const counts = new Map<string, JourneyCounts>();
  for (const entry of (row.counts as unknown[] | undefined) ?? []) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('journey_viewer_state returned unexpected counters');
    }
    const { id, likes_count: likes, comments_count: comments, reposts_count: reposts } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || !isCount(likes) || !isCount(comments) || !isCount(reposts)) {
      throw new Error('journey_viewer_state returned unexpected counters');
    }
    if (asked.has(id)) counts.set(id, { likes, comments, reposts });
  }
  return { stamped: only(row.stamped), reposted: only(row.reposted), saved: only(row.saved), counts };
}

/** See lib/sessionPulseFetch.ts: do not re-ask for a function known to be absent. */
let rpcMissing = false;

/** Test-only. */
export function resetJourneyViewerStateForTests(): void {
  rpcMissing = false;
}

async function fetchBatch(viewerId: string, ids: string[]): Promise<JourneyViewerAnswer> {
  if (!rpcMissing) {
    // `as any`: database.types.ts is generated from the live schema, so this function is not in
    // it until 20261009271000 is applied. It answers for auth.uid() alone — no viewer id is sent.
    const { data, error } = await supabase.rpc('journey_viewer_state' as any, { p_ids: ids } as any);
    if (!error) return parseJourneyViewerState(data, ids);
    // A timeout, a 5xx or a refusal is NOT a reason to ask the same database three times over.
    if (!isMissingRpc(error)) throw new Error(error.message || 'journey_viewer_state failed');
    rpcMissing = true;
  }
  // Before the migration: the three reads each card used to make, once for the whole page.
  const [stamps, reposts, saves] = await Promise.all([
    supabase.from('turismo_journey_stamps').select('journey_id').eq('author_id', viewerId).in('journey_id', ids),
    supabase.from('turismo_journey_reposts').select('journey_id').eq('author_id', viewerId).in('journey_id', ids),
    supabase.from('saved_items').select('journey_id').eq('user_id', viewerId).eq('item_type', 'journey').in('journey_id', ids),
  ]);
  for (const result of [stamps, reposts, saves]) {
    if (result.error) throw new Error(result.error.message);
  }
  const journeyIdsOf = (rows: Array<{ journey_id: string | null }> | null) =>
    (rows ?? []).map((row) => row.journey_id).filter((id): id is string => typeof id === 'string');
  return parseJourneyViewerState({
    stamped: journeyIdsOf(stamps.data),
    reposted: journeyIdsOf(reposts.data),
    saved: journeyIdsOf(saves.data),
  }, ids);
}

/**
 * The viewer's state on these journeys: ONE request for up to JOURNEY_STATE_BATCH_MAX of them
 * (a page holds five on the Home; a profile with more than 100 journeys costs one more per 100).
 * Throws when it could not be read: the cards then draw without it, as unstamped.
 */
export async function fetchJourneyViewerState(viewerId: string, ids: readonly string[]): Promise<JourneyViewerAnswer> {
  const unique = journeyIdsForState(ids);
  const answer: JourneyViewerAnswer = { stamped: [], reposted: [], saved: [], counts: new Map() };
  for (let start = 0; start < unique.length; start += JOURNEY_STATE_BATCH_MAX) {
    const part = await fetchBatch(viewerId, unique.slice(start, start + JOURNEY_STATE_BATCH_MAX));
    answer.stamped.push(...part.stamped);
    answer.reposted.push(...part.reposted);
    answer.saved.push(...part.saved);
    part.counts.forEach((counts, id) => answer.counts.set(id, counts));
  }
  return answer;
}

/** The ids no earlier answer has covered. */
export function uncoveredJourneyIds(previous: JourneyStateSets | undefined, ids: readonly string[]): string[] {
  return previous ? ids.filter((id) => !previous.covered.has(id)) : [...ids];
}

/**
 * Folds an answer into what the page knows. An AUTHORITATIVE answer is the whole truth about the
 * ids asked — a stamp undone on another device goes out, and counters it does not carry fall
 * back to the page's own rows; otherwise what is already known is kept.
 */
export function mergeJourneyAnswer(
  previous: JourneyStateSets | undefined,
  answer: JourneyViewerAnswer,
  askedIds: readonly string[],
  authoritative: boolean,
): JourneyStateSets {
  const merge = (base: ReadonlySet<string> | undefined, answered: readonly string[]) => {
    const next = new Set(base);
    if (authoritative) askedIds.forEach((id) => next.delete(id));
    answered.forEach((id) => next.add(id));
    return next;
  };
  const counts = new Map(previous?.counts);
  if (authoritative) askedIds.forEach((id) => counts.delete(id));
  answer.counts.forEach((value, id) => counts.set(id, value));
  return {
    stamped: merge(previous?.stamped, answer.stamped),
    reposted: merge(previous?.reposted, answer.reposted),
    saved: merge(previous?.saved, answer.saved),
    counts,
    covered: new Set([...(previous?.covered ?? []), ...askedIds]),
  };
}

/**
 * Lays the viewer's state onto a page's journey items — only the ones an answer covered, so an
 * item nobody has answered for keeps what it carries. Returns the SAME item when nothing changed,
 * so a card's props keep their identity (see mergeFeedInteractions).
 */
export function applyJourneyState<T extends { id: string; type: string }>(
  items: readonly T[],
  state: JourneyStateSets | undefined,
): T[] {
  if (!state) return items as T[];
  return items.map((item) => {
    if (item.type !== 'turismo_journey' || !state.covered.has(item.id)) return item;
    const card = item as unknown as JourneyCardState;
    const next: JourneyCardState = {
      isStamped: state.stamped.has(item.id),
      isReposted: state.reposted.has(item.id),
      isSaved: state.saved.has(item.id),
    };
    const counts = state.counts.get(item.id);
    if (counts) Object.assign(next, { likes: counts.likes, comments: counts.comments, reposts: counts.reposts });
    const changed = (Object.keys(next) as Array<keyof JourneyCardState>).some((field) => card[field] !== next[field]);
    return changed ? { ...item, ...next } : item;
  });
}

/**
 * The Home's personal layer with a journey answer folded in. Only into a layer that exists: the
 * post answer creates it (lib/feedOverlay.ts). When that failed there is no layer, the journey
 * answer is dropped with it, and useHomeFeed's recovery asks for both again — a journey answer
 * alone must not make a failed personal layer look present.
 */
export function withJourneyAnswer(
  previous: FeedOverlay | undefined,
  answer: JourneyViewerAnswer,
  askedIds: readonly string[],
  authoritative: boolean,
): FeedOverlay | undefined {
  if (!previous) return previous;
  return { ...previous, journeys: mergeJourneyAnswer(previous.journeys, answer, askedIds, authoritative) };
}

/** One journey's new state in a page's sets. */
export function patchJourneyState(state: JourneyStateSets, journeyId: string, patch: JourneyStatePatch): JourneyStateSets {
  const flag = (set: Set<string>, value: boolean | undefined) => {
    if (value === undefined) return set;
    const next = new Set(set);
    if (value) next.add(journeyId);
    else next.delete(journeyId);
    return next;
  };
  return {
    stamped: flag(state.stamped, patch.stamped),
    reposted: flag(state.reposted, patch.reposted),
    saved: flag(state.saved, patch.saved),
    counts: patch.counts ? new Map(state.counts).set(journeyId, patch.counts) : state.counts,
    covered: state.covered,
  };
}

/**
 * A toggle's new state, written back to every page that holds this journey's state for this
 * viewer: the Home's personal layer and the profile journey lists. Only where an answer covered
 * the journey — nothing is invented for a page that never asked. Called again with the previous
 * state when the write fails.
 */
export function writeJourneyState(queryClient: QueryClient, viewerId: ViewerId, journeyId: string, patch: JourneyStatePatch): void {
  if (!viewerId) return;
  queryClient.setQueryData<FeedOverlay>(queryKeys.feedInteractions.overlay(viewerId), (current) => (
    current?.journeys?.covered.has(journeyId)
      ? { ...current, journeys: patchJourneyState(current.journeys, journeyId, patch) }
      : current
  ));
  queryClient.setQueriesData<JourneyStateSets>({ queryKey: queryKeys.profiles.journeyStateForViewer(viewerId) }, (current) => (
    current?.covered.has(journeyId) ? patchJourneyState(current, journeyId, patch) : current
  ));
}

/**
 * A profile's journey list: one request for every card on it. Keyed by the viewer and the ids,
 * so another account, or a list that gained a journey, is a different answer.
 */
export function journeyViewerStateQueryOptions(viewerId: ViewerId, ownerId: string | null | undefined, ids: readonly unknown[]) {
  const unique = journeyIdsForState(ids);
  return {
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.profiles.journeyState(viewerId, ownerId ?? 'none', unique),
    queryFn: async (): Promise<JourneyStateSets> => {
      if (!viewerId) throw new Error('AUTH_REQUIRED');
      return mergeJourneyAnswer(undefined, await fetchJourneyViewerState(viewerId, unique), unique, true);
    },
    enabled: Boolean(viewerId) && unique.length > 0,
  };
}
