/**
 * Paths — Supabase RPC wrappers.
 *
 * Every read here is OPTIONAL enrichment of a page that must work without it. So the
 * contract of this module is: never throw for a missing/disabled/failed Path, return the
 * empty-but-valid shape instead, and let the caller render its normal experience (§27).
 * The one exception is `setPathState`, which is a deliberate user action and therefore
 * does surface failures.
 */

import { supabase } from '../supabase';
import { loadConfigPart } from '../configBundle';
import type { Json } from '../database.types';
import {
  DEFAULT_PATHS_CONFIG,
  type ContextualPath,
  type PathDetail,
  type PathSignal,
  type PathStatus,
  type PathSummary,
  type PathsConfig,
  type PathSurface,
  type RelatedVideosResult,
} from './types';

/** Logs only in development. Paths failing must be invisible to the person watching. */
function quiet(context: string, error: unknown): void {
  if (import.meta.env.DEV) console.warn(`[paths] ${context}`, error);
}

/**
 * Per-viewer feature flags.
 *
 * Falls back to everything-off, which is the same answer the page gets for a guest or a
 * user outside the rollout — so a failure here degrades to "no Paths", never to an error.
 * That fallback is the shared DEFAULT_PATHS_CONFIG object itself, while a real answer is
 * always a fresh object: isPathsConfigFallback tells them apart for the one caller that has to
 * (the Shorts rail must not treat a failed read as "this viewer has no Paths").
 */
export function isPathsConfigFallback(config: PathsConfig): boolean {
  return config === DEFAULT_PATHS_CONFIG;
}

export async function fetchPathsConfig(): Promise<PathsConfig> {
  // Through the Worker when it serves the route (lib/configBundle.ts, part 'paths'): the same
  // paths_get_config with this account's token. Null means the direct RPC below.
  const edge = await loadConfigPart('paths');
  if (edge) return { ...DEFAULT_PATHS_CONFIG, ...edge.value };
  try {
    const { data, error } = await supabase.rpc('paths_get_config');
    if (error || !data) return DEFAULT_PATHS_CONFIG;
    return { ...DEFAULT_PATHS_CONFIG, ...(data as unknown as PathsConfig) };
  } catch (error) {
    quiet('config', error);
    return DEFAULT_PATHS_CONFIG;
  }
}

/**
 * The viewer's own eligible Paths.
 *
 * Returns only what the server judged high-confidence (or what the user explicitly
 * opened). The raw behavioural history never leaves the database.
 */
export async function fetchMyPaths(): Promise<PathSummary[]> {
  try {
    const { data, error } = await supabase.rpc('paths_my_state');
    if (error || !data) return [];
    const payload = data as unknown as { enabled?: boolean; paths?: PathSummary[] };
    if (!payload?.enabled || !Array.isArray(payload.paths)) return [];
    return payload.paths;
  } catch (error) {
    quiet('my-state', error);
    return [];
  }
}

/**
 * Related videos for one video post.
 *
 * An empty list is a completely normal answer — the flag may be off, the viewer may be
 * outside the rollout, or there may simply be no related content yet. The caller renders
 * nothing in that case rather than an error state.
 */
export async function fetchRelatedVideos(
  postId: string,
  limit = 6
): Promise<RelatedVideosResult> {
  const empty: RelatedVideosResult = { videos: [], personalized: false };
  if (!postId) return empty;
  try {
    const { data, error } = await supabase.rpc('paths_related_videos', {
      p_post_id: postId,
      p_limit: limit,
    });
    if (error || !data) return empty;
    const payload = data as unknown as RelatedVideosResult;
    return {
      videos: Array.isArray(payload?.videos) ? payload.videos : [],
      personalized: Boolean(payload?.personalized),
    };
  } catch (error) {
    quiet('related-videos', error);
    return empty;
  }
}

/**
 * The thematic Path for one video.
 *
 * `found: false` is the normal answer for any video whose classification names no
 * destination — showing an unrelated Path would be noise dressed as relevance, so the
 * caller renders nothing at all.
 */
export async function fetchContextualPath(postId: string): Promise<ContextualPath> {
  const none: ContextualPath = { found: false };
  if (!postId) return none;
  try {
    const { data, error } = await supabase.rpc('paths_contextual_for_post', {
      p_post_id: postId,
    });
    if (error || !data) return none;
    return data as unknown as ContextualPath;
  } catch (error) {
    quiet('contextual', error);
    return none;
  }
}

/**
 * The thematic Path for one Short.
 *
 * Mirrors `fetchContextualPath` but keys on `shorts.id`. The server-side RPC
 * (`paths_contextual_for_short`) also classifies-on-demand if the Short has no tag row
 * yet — cheap because a Short's caption is small — so the first call for a fresh Short
 * pays the classification cost, and every subsequent one is a straight lookup.
 *
 * Same "found:false is a normal answer" contract as the post variant: the caller renders
 * nothing rather than substituting an unrelated Path.
 */
export async function fetchContextualPathForShort(shortId: string): Promise<ContextualPath> {
  const none: ContextualPath = { found: false };
  if (!shortId) return none;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await supabase.rpc('paths_contextual_for_short' as any, {
      p_short_id: shortId,
    });
    if (error || !data) return none;
    return data as unknown as ContextualPath;
  } catch (error) {
    quiet('contextual-short', error);
    return none;
  }
}

/** One Path's stages, with content resolved fresh for this viewer. */
export async function fetchPathDetail(slug: string, perStage = 3): Promise<PathDetail> {
  try {
    const { data, error } = await supabase.rpc('paths_detail', {
      p_slug: slug,
      p_per_stage: perStage,
    });
    if (error || !data) return { found: false };
    return data as unknown as PathDetail;
  } catch (error) {
    quiet('detail', error);
    return { found: false };
  }
}

/**
 * Open, dismiss or complete one of the viewer's own Paths.
 *
 * Unlike the reads above this DOES throw: it is an explicit user action, and silently
 * swallowing a failed dismissal would leave someone facing a Path they just rejected.
 */
export async function setPathState(pathId: string, status: PathStatus): Promise<void> {
  const { error } = await supabase.rpc('paths_set_state', {
    p_path_id: pathId,
    p_status: status,
  });
  if (error) throw error;
}

/**
 * Routes Paths signals through the unified ingestion RPC.
 *
 * `rec_record_events` is a strict superset of `paths_record_signals`: it accepts every
 * Paths event type, writes the same path_signal_events rows (path_id included, so the
 * Paths admin funnel is unaffected), and credits the same user_intent_scores using the
 * same paths_settings weights. What it adds is the cross-surface interest profile — which
 * is the entire reason to route through it. Watching a video about working in Germany
 * should improve the German specialists, communities and jobs a person is shown, and
 * before this it could not, because the video signal never left the Paths tables.
 *
 * The two RPCs must never both receive the same event, or it would be scored twice. This
 * is the only call site, so switching it switches everything.
 *
 * `paths_record_signals` stays deployed and unchanged as the rollback target: flipping
 * PATHS_SIGNALS_VIA_REC_ENGINE back to false restores the previous behaviour exactly, with
 * no migration and no redeploy of the database.
 *
 * Fire-and-forget by design — losing telemetry must never interrupt someone watching a
 * video. Prefer `recordPathSignal` from ./signals, which batches for you; this is the raw
 * transport underneath it.
 */
export const PATHS_SIGNALS_VIA_REC_ENGINE = true;

export async function sendPathSignals(
  events: PathSignal[],
  surface?: PathSurface
): Promise<void> {
  if (!events.length) return;
  try {
    if (PATHS_SIGNALS_VIA_REC_ENGINE) {
      // Translate to the unified payload. A Paths signal names a post via `postId`; the
      // unified vocabulary names any entity via `kind` + `id`, and `watchSeconds` is the
      // video-specific spelling of `dwellSeconds`.
      const translated = events.map((event) => ({
        type: event.type,
        ...(event.postId ? { kind: 'post' as const, id: event.postId } : {}),
        ...(event.pathId ? { pathId: event.pathId } : {}),
        ...(event.countryId ? { countryId: event.countryId } : {}),
        ...(event.intentType ? { intentType: event.intentType } : {}),
        ...(event.watchSeconds != null ? { dwellSeconds: event.watchSeconds } : {}),
        ...(event.percentWatched != null ? { percentWatched: event.percentWatched } : {}),
        ...(event.surface ? { surface: event.surface } : {}),
      }));
      const { error } = await supabase.rpc('rec_record_events', {
        p_events: translated as unknown as Json,
        p_surface: surface ?? undefined,
      });
      if (error) quiet('signals', error);
      return;
    }

    const { error } = await supabase.rpc('paths_record_signals', {
      // The RPC takes jsonb; the generated Json type carries an index signature our
      // interface deliberately does not, so this crosses that boundary explicitly.
      p_events: events as unknown as Json,
      p_surface: surface ?? undefined,
    });
    if (error) quiet('signals', error);
  } catch (error) {
    quiet('signals', error);
  }
}

/** Aggregate Path performance for the admin surface. Throws — admins want to see failures. */
export async function fetchPathsAdminOverview(days = 30): Promise<unknown> {
  const { data, error } = await supabase.rpc('paths_admin_overview', { p_days: days });
  if (error) throw error;
  return data;
}
