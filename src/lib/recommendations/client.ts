/**
 * Unified recommendation engine — Worker-backed reads, soft-empty on miss.
 *
 * CONTRACT: every read here is OPTIONAL enrichment of a page that must work without it.
 * So nothing in this module throws for a missing, disabled or failed recommendation — it
 * returns the empty-but-valid shape and lets the caller render its ordinary experience.
 * The same discipline src/lib/paths/pathsClient.ts already follows, for the same reason:
 * a ranking failure must never be visible as a broken page (§38).
 *
 * Ranked suggestions go through `GET /api/rec/suggest` (Worker rate limit + queue) so the
 * browser never calls `rec_recommend` directly. Writes (preferences, dismiss) still use
 * the existing RPCs until those move too.
 *
 * The exceptions are the two deliberate user ACTIONS — saving preferences and dismissing
 * something — which do surface failures, because silently discarding a choice someone
 * made is worse than showing them an error.
 */

import { supabase } from '../supabase';
import { loadConfigPart } from '../configBundle';
import { freshAccessToken } from '../freshAccessToken';
import { platformUrl } from '../platform';
import {
  DEFAULT_REC_CONFIG,
  DEFAULT_REC_PREFERENCES,
  type RecConfig,
  type RecEvent,
  type RecFeedbackReason,
  type RecFeedbackScope,
  type RecItem,
  type RecPreferences,
  type RecProfile,
  type RecResult,
  type RecSurface,
} from './types';

/** Logs only in development. A recommendation failing must be invisible in production. */
function quiet(context: string, error: unknown): void {
  if (import.meta.env.DEV) console.warn(`[rec] ${context}`, error);
}

function emptyResult(surface: RecSurface): RecResult {
  return { surface, personalized: false, items: [] };
}

function isRecItem(value: unknown): value is RecItem {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as RecItem).id === 'string' &&
    typeof (value as RecItem).reason === 'string'
  );
}

/**
 * Ranked candidates for one surface.
 *
 * Served by the Worker (`/api/rec/suggest`) so Home, Shorts, Stories and Search share one
 * rate-limited queue. `personalized: false` is a normal answer, not a failure — the viewer
 * opted out, the surface is off, or the profile is too thin. Soft-empty on any miss.
 */
export async function fetchRecommendations(
  surface: RecSurface,
  limit = 12,
  offset = 0
): Promise<RecResult> {
  try {
    const token = await freshAccessToken();
    if (!token) return emptyResult(surface);
    const params = new URLSearchParams({
      surface,
      limit: String(Math.max(1, Math.min(80, Math.trunc(limit) || 12))),
      offset: String(Math.max(0, Math.min(500, Math.trunc(offset) || 0))),
    });
    const response = await fetch(platformUrl(`/api/rec/suggest?${params}`), {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    if (!response.ok) return emptyResult(surface);
    const payload = (await response.json()) as Partial<RecResult>;
    const items = Array.isArray(payload.items) ? payload.items.filter(isRecItem) : [];
    return {
      surface,
      personalized: payload.personalized === true,
      items,
    };
  } catch (error) {
    quiet(`recommend:${surface}`, error);
    return emptyResult(surface);
  }
}

/**
 * Ranked ids only, in order.
 *
 * The common integration: a page that already fetches its own rows uses this to reorder
 * them, rather than accepting a second differently-shaped payload and rebuilding its cards
 * (§31). Returns an empty array on any failure, which callers read as "keep my own order".
 */
export async function fetchRecommendedOrder(
  surface: RecSurface,
  limit = 50
): Promise<string[]> {
  const result = await fetchRecommendations(surface, limit, 0);
  return result.items.map((item) => item.id);
}

/**
 * Per-viewer flags. Falls back to everything-off, which is a safe, working state.
 *
 * Read through the Worker (lib/configBundle.ts, part 'rec') when it serves the route — the same
 * rec_get_config, called with this account's token — and from the direct RPC otherwise.
 */
export async function fetchRecConfig(): Promise<RecConfig> {
  const edge = await loadConfigPart('rec');
  if (edge) return { ...DEFAULT_REC_CONFIG, ...edge.value };
  try {
    const { data, error } = await supabase.rpc('rec_get_config');
    if (error || !data) return DEFAULT_REC_CONFIG;
    return { ...DEFAULT_REC_CONFIG, ...(data as unknown as RecConfig) };
  } catch (error) {
    quiet('config', error);
    return DEFAULT_REC_CONFIG;
  }
}

/** What the engine thinks the viewer is interested in. Labels only. */
export async function fetchRecProfile(): Promise<RecProfile | null> {
  try {
    const { data, error } = await supabase.rpc('rec_my_profile');
    if (error || !data) return null;
    return data as unknown as RecProfile;
  } catch (error) {
    quiet('profile', error);
    return null;
  }
}

export async function fetchRecPreferences(): Promise<RecPreferences> {
  try {
    const { data, error } = await supabase.rpc('rec_my_preferences');
    if (error || !data) return DEFAULT_REC_PREFERENCES;
    return { ...DEFAULT_REC_PREFERENCES, ...(data as unknown as RecPreferences) };
  } catch (error) {
    quiet('preferences', error);
    return DEFAULT_REC_PREFERENCES;
  }
}

/**
 * Saves a partial preference change.
 *
 * Deliberately throws on failure: this is a choice the person made, and pretending it
 * saved would be worse than an error. Partial by design — the settings UI can flip one
 * switch without sending, and therefore without being able to clobber, everything else.
 */
export async function saveRecPreferences(
  patch: Partial<RecPreferences>
): Promise<RecPreferences> {
  const { data, error } = await supabase.rpc('rec_set_preferences', {
    p_patch: patch as never,
  });
  if (error) throw error;
  return { ...DEFAULT_REC_PREFERENCES, ...(data as unknown as RecPreferences) };
}

/**
 * "Not interested."
 *
 * Scope decides how far it travels: 'entity' hides one item permanently, the broader
 * scopes expire. A reason is optional and must never be required of the user (§28).
 */
export async function markNotInterested(
  scope: RecFeedbackScope,
  key: string,
  entityKind?: string,
  reason?: RecFeedbackReason
): Promise<void> {
  const { error } = await supabase.rpc('rec_not_interested', {
    p_scope: scope,
    p_key: key,
    p_entity_kind: entityKind ?? null,
    p_reason: reason ?? null,
  });
  if (error) throw error;
}

/** Undo, so a dismissal is never a one-way door. */
export async function undoNotInterested(
  scope: RecFeedbackScope,
  key: string
): Promise<void> {
  const { error } = await supabase.rpc('rec_undo_not_interested', {
    p_scope: scope,
    p_key: key,
  });
  if (error) throw error;
}

/**
 * Raw batched event write.
 *
 * Prefer `recordRecEvent` from ./signals, which buffers for you. This is the transport it
 * calls, exported separately so the batching layer can be unit-tested without a network.
 */
export async function sendRecEvents(
  events: RecEvent[],
  surface?: string
): Promise<void> {
  if (events.length === 0) return;
  try {
    await supabase.rpc('rec_record_events', {
      p_events: events as never,
      p_surface: surface ?? null,
    });
  } catch (error) {
    quiet('events', error);
  }
}

/**
 * Home Feed sessions — a frozen, ranked ordering the client pages through instead of
 * re-ranking on every request. See rec_feed_open_session/rec_feed_session_page and
 * docs/recommendation-engine.md for why: ranking across OFFSET pages is unsafe (a score
 * that moves between page 1 and page 2 gets a row served twice or skipped), so the server
 * ranks once, freezes the id order, and every page is a read against that frozen list,
 * re-authorized at read time.
 *
 * Both functions return `null`/`[]` on ANY failure rather than throwing — this is
 * optional-enrichment infrastructure behind a rollout flag, and the caller's fallback is
 * always "use the feed exactly as it worked before this file existed".
 */
export interface FeedSessionResult {
  sessionId: string | null;
  personalized: boolean;
  /** Ordered post ids for the first page — callers still fetch full rows themselves. */
  ids: string[];
}

export async function openFeedSession(
  pool = 200,
  limit = 20
): Promise<FeedSessionResult> {
  const empty: FeedSessionResult = { sessionId: null, personalized: false, ids: [] };
  try {
    const { data, error } = await supabase.rpc('rec_feed_open_session', {
      p_pool: pool,
      p_limit: limit,
    });
    if (error || !data) return empty;
    const payload = data as unknown as {
      sessionId?: string | null;
      personalized?: boolean;
      items?: { id: string }[];
    };
    if (!payload.sessionId) return empty;
    return {
      sessionId: payload.sessionId,
      personalized: payload.personalized === true,
      ids: Array.isArray(payload.items) ? payload.items.map((i) => i.id).filter(Boolean) : [],
    };
  } catch (error) {
    quiet('feed-session-open', error);
    return empty;
  }
}

export async function fetchFeedSessionPage(
  sessionId: string,
  offset: number,
  limit: number
): Promise<string[]> {
  try {
    const { data, error } = await supabase.rpc('rec_feed_session_page', {
      p_session: sessionId,
      p_offset: offset,
      p_limit: limit,
    });
    if (error || !data) return [];
    const items = data as unknown as { id: string }[];
    return Array.isArray(items) ? items.map((i) => i.id).filter(Boolean) : [];
  } catch (error) {
    quiet('feed-session-page', error);
    return [];
  }
}
