/**
 * Shorts — typed client for the database RPCs and the Worker routes.
 *
 * Every mutation goes through a SECURITY DEFINER RPC that re-checks authorization in
 * Postgres, so nothing here needs to be (or can be) trusted. This module's job is types,
 * one place for the endpoint names, and turning database error codes into messages a
 * person can act on.
 */

import { AUTH_STORAGE_KEY, supabase } from './supabase';
import { socialApi } from './socialApi';
import type { Json } from './database.types';
import type { ShortsConfig, ShortsSurface } from './shortsConfig';
import { DEFAULT_SHORTS_CONFIG, SHORTS_PLAYBACK } from './shortsConfig';
import { CONTENT_TAGS_MESSAGES, contentTagsErrorFrom } from './paths/contentTags';
import { busyRetryDelayMs, engagementPipelineState, sendToPipeline } from './engagementPipeline';
import { loadConfigPart } from './configBundle';
import { timeoutSignal } from './timeoutSignal';
import { SHORT_RENDITION_FILE_RE, isRenditionLabel } from './shortsRenditionLadder';
import type { ShortRendition } from './shortsRenditionLadder';
import { mediaSrc, platformUrl } from './platform';

export type { ShortRendition } from './shortsRenditionLadder';

export interface ShortFeedItem {
  id: string;
  business_page_id: string;
  page_name: string | null;
  page_logo_url: string | null;
  page_category: string | null;
  page_public_id: string | null;
  author_user_id: string;
  caption: string | null;
  category: string | null;
  language: string | null;
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
  aspect_ratio: number | null;
  playback_type: 'mp4' | 'hls';
  video_path: string | null;
  master_manifest_path: string | null;
  poster_path: string | null;
  thumbnail_path: string | null;
  likes_count: number;
  comments_count: number;
  shares_count: number;
  saves_count: number;
  views_count: number;
  is_sponsored: boolean;
  published_at: string | null;
  viewer_liked: boolean;
  viewer_saved: boolean;
  viewer_following: boolean;
  score: number | null;
  /** Reposts (2026-10-24). Absent from a page cached before they existed: none, not reposted. */
  reposts_count?: number;
  viewer_reposted?: boolean;
}

export interface ShortStudioItem {
  id: string;
  caption: string | null;
  status: string;
  moderation_status: string;
  moderation_reason: string | null;
  failure_reason: string | null;
  visibility: string;
  poster_path: string | null;
  video_path: string | null;
  playback_type: 'mp4' | 'hls';
  duration_seconds: number | null;
  views_count: number;
  likes_count: number;
  comments_count: number;
  shares_count: number;
  saves_count: number;
  quality_score: number;
  created_at: string;
  published_at: string | null;
}

/**
 * Why a card could not play, in the fixed vocabulary the Worker's telemetry accepts. The
 * ranking never sees these: the ingest route writes them to Analytics Engine and drops them
 * before the queue, and the direct RPC path strips them here (see recordShortEngagementDirect).
 * Nothing is sent at all until the Worker has shown it records them (workerRecordsPlaybackErrors).
 */
export const SHORT_PLAYBACK_ERROR_REASONS = [
  'no_token', 'refused', 'undecided', 'expired', 'missing', 'transient', 'stalled', 'decode', 'autoplay_blocked',
] as const;
export type ShortPlaybackErrorReason = (typeof SHORT_PLAYBACK_ERROR_REASONS)[number];

export type ShortEngagementEvent =
  | {
      type:
        | 'impression' | 'view' | 'watch' | 'completed' | 'replayed' | 'skipped'
        | 'shared' | 'profile_visit' | 'followed' | 'not_interested';
      watch_ms?: number;
      percent?: number;
    }
  | { type: 'playback_error'; reason: ShortPlaybackErrorReason };

/**
 * A playback token is minted per short and lives half an hour; the poster pair (`p_exp`,
 * `p_sig`), when the Worker mints one, lives a day and is accepted only for thumbnail names.
 *
 * `usableUntilMs` and `posterUsableUntilMs` are stamped on THIS device, from the moment the
 * answer arrived and the server's own `ttl` — never derived from `exp`. A phone whose clock
 * runs half an hour ahead used to judge every fresh token already expired, and showed black
 * cards on every Short for ever; local elapsed time is the only clock both sides agree on.
 * `exp` and `sig` are what goes in the URL, and nothing else.
 */
export interface ShortPlaybackToken {
  exp: number;
  sig: string;
  p_exp?: number;
  p_sig?: string;
  usableUntilMs: number;
  posterUsableUntilMs?: number;
  /** The files this Short can be played from (worker facts cache); absent before a transcode. */
  renditions?: ShortRendition[];
}

/** Which use a token is being judged for: the video, or only a poster/thumbnail. */
export type ShortTokenScope = 'playback' | 'poster';

/** The names the media route serves from shorts/thumbnails/ — in step with worker/shorts.ts THUMBNAIL_FILES. */
export const SHORT_THUMBNAIL_FILES: ReadonlySet<string> = new Set([
  'poster.webp', 'poster.jpg', 'poster.png',
  'thumbnail.webp', 'thumbnail.jpg', 'thumbnail.png',
]);

/**
 * Turns a Postgres error into something worth showing. The custom S00xx codes come from
 * the Shorts RPCs; 42501 is the platform's standard "not allowed", which for these paths
 * almost always means the account is not a publisher for that page.
 */
export function shortsErrorMessage(error: unknown, fallback = 'Ocorreu um erro. Tenta novamente.'): string {
  const err = error as { code?: string; message?: string } | null;
  if (!err) return fallback;
  // The two required Paths fields (migration 20261006120000).
  const tagsError = contentTagsErrorFrom(err);
  if (tagsError) return CONTENT_TAGS_MESSAGES[tagsError][1];
  switch (err.code) {
    case '42501': return 'Não tens permissão para esta ação.';
    case 'S0001': return 'A publicação de Shorts está desativada de momento.';
    case 'S0002': return 'Conta bloqueada: conclui a verificação exigida pela administração.';
    case 'S0003': return 'A publicação de Shorts está suspensa para esta página.';
    case 'S0004': return 'Demasiados pedidos. Tenta novamente daqui a pouco.';
    case 'S0005': return 'O vídeo excede o tamanho máximo permitido.';
    case 'S0006': return 'Este envio já foi finalizado.';
    case 'S0007': return 'Já tens envios a decorrer para esta página.';
    case 'S0008': return 'Limite diário de Shorts atingido para esta página.';
    case 'S0009': return 'Limite mensal de Shorts atingido para esta página.';
    case 'S0010': return 'Limite mensal de volume de envio atingido para esta página.';
    case 'S0011': return 'Limite de armazenamento atingido para esta página.';
    case 'S0012': return 'Este Short não está num estado que permita esta ação.';
    case 'S0013': return 'A sessão de envio expirou. Começa de novo.';
    case 'S0016': return 'Este Short ainda não tem vídeo.';
    case '22001': return 'O texto excede o limite permitido.';
    default: return err.message || fallback;
  }
}

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

// --- Configuration --------------------------------------------------------------------
export async function fetchShortsConfig(): Promise<ShortsConfig> {
  // Through the Worker when it serves the route (lib/configBundle.ts, part 'shorts'): the same
  // shorts_get_config with this account's token, never cached — publishable_pages and can_moderate
  // are this account's own. Null (a visitor, the route off, any failure) means the direct RPC.
  const edge = await loadConfigPart('shorts');
  if (edge) return { ...DEFAULT_SHORTS_CONFIG, ...edge.value };
  const { data, error } = await supabase.rpc('shorts_get_config');
  if (error || !data) return DEFAULT_SHORTS_CONFIG;
  return { ...DEFAULT_SHORTS_CONFIG, ...(data as unknown as ShortsConfig) };
}

// --- Feeds ----------------------------------------------------------------------------
export async function fetchForYouFeed(limit: number, exclude: string[]): Promise<ShortFeedItem[]> {
  const { data, error } = await supabase.rpc('shorts_for_you_feed', {
    p_limit: limit,
    p_exclude: exclude,
  });
  if (error) throw error;
  return (data ?? []) as unknown as ShortFeedItem[];
}

// Browse grid (the Feed's "Vídeos" tab): recency-ordered, no exclusion, so a
// clip already watched still shows up — see shorts_browse_feed's own comment
// for why the swipe feed's shorts_for_you_feed is wrong for this surface.
export async function fetchBrowseFeed(limit: number, before: string | null): Promise<ShortFeedItem[]> {
  // Stays on the direct RPC on purpose (2026-10-09). An edge route for this grid was written and
  // withdrawn the same day: measured, it is the cheapest Shorts read there is (6.97 ms, a plain
  // ORDER BY published_at with no ranking to save) and the edge version did not reduce database
  // calls (1 → 1) while losing muted authors and ending pagination early. Its real scaling fix is an
  // index on published_at, not a route.
  const { data, error } = await supabase.rpc('shorts_browse_feed', {
    p_limit: limit,
    p_before: before,
  });
  if (error) throw error;
  return (data ?? []) as unknown as ShortFeedItem[];
}

/**
 * The Home Feed's viral discovery row. Ranked like the for-you feed (quality_score,
 * the same freshness half-life, the same affinity weights, all read from the one
 * shorts_settings.ranking config) but without its impressions/completed exclusion, so a
 * clip the viewer has already seen can still be shown as something that is performing —
 * only an explicit "not interested"/report takes a Short out. `exclude` is session dedup,
 * not history: pass what this page load has already shown.
 */
export async function fetchViralShorts(limit: number, exclude: string[]): Promise<ShortFeedItem[]> {
  const edge = await fetchViralShortsFromEdge(limit, exclude);
  if (edge) return edge;
  const { data, error } = await supabase.rpc('shorts_viral_feed', {
    p_limit: limit,
    p_exclude: exclude,
  });
  if (error) throw error;
  return (data ?? []) as unknown as ShortFeedItem[];
}

/**
 * The same ranking, done at the edge (worker/shortsFeed.ts) from the shared pool the Worker's cron
 * already keeps, so `shorts_viral_feed` stops running once per viewer in Postgres. Measured on
 * production 2026-10-09: that function was 10 873 calls at 17.5 ms, 190 198 ms of database time.
 *
 * Returns null — never throws, never an empty array — for every reason the edge might not answer:
 * the SHORTS_EDGE switch off or this account outside its share (404 SHORTS_EDGE_OFF), a leaf the
 * Worker could not read, a network failure, or a 200 that is not JSON (which in practice means the
 * SPA shell answered the route instead of the Worker, the same trap documented on the playback-token
 * path). Null means "fall back to the direct RPC", so the feed is never empty because of this.
 *
 * `exclude` is session dedup, bounded here as the route bounds it: a longer list would only grow the
 * query string past what is useful.
 */
const EDGE_VIRAL_MAX_EXCLUDE = 200;

async function fetchViralShortsFromEdge(limit: number, exclude: string[]): Promise<ShortFeedItem[] | null> {
  try {
    const params = new URLSearchParams({ limit: String(limit) });
    if (exclude.length > 0) params.set('exclude', exclude.slice(0, EDGE_VIRAL_MAX_EXCLUDE).join(','));
    const res = await fetch(platformUrl(`/api/shorts/viral?${params.toString()}`), {
      method: 'GET',
      headers: { Accept: 'application/json', ...(await authHeader()) },
    });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    if (!Array.isArray(body)) return null;
    return body as ShortFeedItem[];
  } catch {
    return null;
  }
}

export async function fetchFollowingFeed(limit: number, before: string | null): Promise<ShortFeedItem[]> {
  const { data, error } = await supabase.rpc('shorts_following_feed', {
    p_limit: limit,
    p_before: before,
  });
  if (error) throw error;
  return (data ?? []) as unknown as ShortFeedItem[];
}

export async function fetchPageShorts(businessPageId: string, limit: number, before: string | null): Promise<ShortFeedItem[]> {
  const { data, error } = await supabase.rpc('shorts_page_feed', {
    p_business_page_id: businessPageId,
    p_limit: limit,
    p_before: before,
  });
  if (error) throw error;
  return (data ?? []) as unknown as ShortFeedItem[];
}

/** A Short someone reposted, as their profile's Reposts tab draws it (2026-10-24). */
export interface RepostedShort {
  repostedAt: string;
  short: {
    id: string;
    caption: string | null;
    poster_path: string | null;
    video_path: string | null;
    duration_seconds: number | null;
    views_count: number;
    likes_count: number;
  };
}

/**
 * The Shorts a person reposted, newest repost first. RLS on shorts answers only what the reader
 * may see, so a Short since hidden or removed embeds null and is dropped.
 */
export async function fetchRepostedShorts(userId: string, limit = 30): Promise<RepostedShort[]> {
  const { data, error } = await supabase
    .from('short_reposts')
    .select('created_at, short:shorts(id, caption, poster_path, video_path, duration_seconds, views_count, likes_count)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  const reposted: RepostedShort[] = [];
  for (const row of data ?? []) {
    if (row.short) reposted.push({ repostedAt: row.created_at, short: row.short });
  }
  return reposted;
}

export async function fetchShortById(shortId: string): Promise<ShortFeedItem | null> {
  // Stays on the direct RPC on purpose (2026-10-09). An edge route was written and withdrawn the
  // same day: `shorts_get_one` is one primary-key lookup (9.6 ms) and the edge version was 1 → 1
  // calls on the hot path and 1 → 2 for everything per-viewer. Worse, `[]` is truthy, so an edge
  // answer of "nothing shareable" would have stopped this fallback from running — and the author's
  // own draft, a followers-only Short the author does not follow, and a moderator's view of a
  // blocked author all live ONLY on this per-viewer path.
  const { data, error } = await supabase.rpc('shorts_get_one', { p_short_id: shortId });
  if (error) throw error;
  const rows = (data ?? []) as unknown as ShortFeedItem[];
  return rows[0] ?? null;
}

// --- Playback -------------------------------------------------------------------------
/**
 * The mint request itself failed — the network, the Worker, or the session. Distinct from
 * "the server minted nothing for these ids", which is an authorization answer and is
 * reported as an empty token map.
 */
export class ShortsPlaybackTokenError extends Error {
  /**
   * `status` 0 is the network: the request never got an answer (offline, a dead socket, the
   * timeout). `retryAfterMs` is the server's own `Retry-After` on a 429/503 — the earliest
   * moment an AUTOMATIC re-mint makes sense; a tap may always try sooner. `timedOut` marks a
   * status 0 that is this tab's own deadline: the server may simply be slow, and the query
   * the request started can still be running there.
   */
  constructor(readonly status: number, readonly retryAfterMs?: number, readonly timedOut = false) {
    super(`playback-token request failed (${status})`);
    this.name = 'ShortsPlaybackTokenError';
  }
}

/**
 * The server's answer about a batch of ids, in three sets. `refused` is a positive "no"
 * from the database (unpublished, not visible to this viewer, a blocked author) and is
 * final for a good while; `undecided` means the Worker could not check (a timed-out RPC,
 * a restarting PostgREST, a failed block check) and the id deserves another ask. Before
 * 2026-10-15 both came back as the same silence, and a database hiccup showed a thousand
 * viewers "Este Short já não está disponível" for Shorts that were perfectly fine.
 */
export interface ShortPlaybackTokenBatch {
  tokens: Record<string, ShortPlaybackToken>;
  refused: string[];
  undecided: string[];
  /**
   * The lifetimes the server declared, in seconds, for the tokens THIS call minted (the
   * fallback when every token came from memory). Informational: every token already carries
   * its own stamp, which is what usability is judged by.
   */
  ttl: number;
  posterTtl?: number;
  /** A `Retry-After` the server attached to a 200 (rare); automatic re-mints wait this long. */
  retryAfterMs?: number;
}

/**
 * Playback authorization, shared across every surface that shows a Short.
 *
 * In memory only, and never persisted: a token is short-lived authorization, not media
 * identity, so writing one to storage is how it goes stale and starts denying a video
 * that is perfectly fine. Kept at module scope rather than per component because the feed,
 * the profile grid and the home Shorts grid routinely want the same ids at the same
 * moment — without this, each of them minted its own copy of the same token.
 */
const playbackTokenCache = new Map<string, ShortPlaybackToken>();

/**
 * One entry per id whose mint is currently in flight. Two components asking for the same
 * Short in the same tick share one request instead of racing two — the duplicate
 * `playback-token` calls that showed up as pending requests in DevTools.
 */
const inFlightTokenRequests = new Map<string, Promise<ShortPlaybackTokenBatch>>();

/** Drops a cached token so the next request re-mints it (used after a 403 on the media). */
export function invalidatePlaybackToken(shortId: string): void {
  playbackTokenCache.delete(shortId);
}

/** A token as the Worker or the Home aggregator send it: the pairs, maybe stamps, maybe files. */
export interface ShortPlaybackTokenInput {
  exp: number;
  sig: string;
  p_exp?: number;
  p_sig?: string;
  usableUntilMs?: number;
  posterUsableUntilMs?: number;
  renditions?: unknown;
}

/** The lifetimes a mint or aggregator answer declares for its tokens, in seconds. */
export interface ShortPlaybackTokenTtls {
  ttl?: unknown;
  posterTtl?: unknown;
}

function ttlSeconds(value: unknown, fallback: number | null): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Keeps only the rendition entries that are what the Worker promised: a ladder label or the
 * source, a basename that the media route resolves, and real numbers. Anything else is
 * dropped rather than passed to the player, which would otherwise build a URL from it.
 */
function sanitizeRenditions(value: unknown): ShortRendition[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list: ShortRendition[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const r = entry as Record<string, unknown>;
    const label = r.label === 'source' || isRenditionLabel(r.label) ? (r.label as ShortRendition['label']) : null;
    if (!label || typeof r.file !== 'string' || !SHORT_RENDITION_FILE_RE.test(r.file)) continue;
    const numbers = [r.width, r.height, r.bytes, r.bitrate];
    if (!numbers.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)) continue;
    list.push({
      label, file: r.file,
      width: r.width as number, height: r.height as number, bytes: r.bytes as number, bitrate: r.bitrate as number,
    });
  }
  return list.length > 0 ? list : undefined;
}

/**
 * Stamps a token with the moment it stops being usable ON THIS DEVICE: when it was received
 * plus the server's ttl, less the safety margin. A stamp that is already there is kept — a
 * token re-primed from a cached payload must not be given a second life.
 *
 * The poster pair is stamped only when the answer declared a lifetime for it; without one it
 * is as good as absent, and `shortMediaUrl` falls back to the playback pair for the poster.
 */
function stampPlaybackToken(
  input: ShortPlaybackTokenInput,
  ttls: ShortPlaybackTokenTtls,
  receivedAtMs: number
): ShortPlaybackToken | null {
  if (typeof input.exp !== 'number' || !Number.isFinite(input.exp) || typeof input.sig !== 'string' || !input.sig) {
    return null;
  }
  const margin = SHORTS_PLAYBACK.tokenSafetyMarginSeconds;
  const ttl = ttlSeconds(ttls.ttl, SHORTS_PLAYBACK.tokenFallbackTtlSeconds) as number;
  const token: ShortPlaybackToken = {
    exp: input.exp,
    sig: input.sig,
    usableUntilMs: typeof input.usableUntilMs === 'number' && Number.isFinite(input.usableUntilMs)
      ? input.usableUntilMs
      : receivedAtMs + (ttl - margin) * 1000,
  };
  if (typeof input.p_exp === 'number' && Number.isFinite(input.p_exp) && typeof input.p_sig === 'string' && input.p_sig) {
    const posterTtl = ttlSeconds(ttls.posterTtl, null);
    const stamp = typeof input.posterUsableUntilMs === 'number' && Number.isFinite(input.posterUsableUntilMs)
      ? input.posterUsableUntilMs
      : posterTtl === null ? null : receivedAtMs + (posterTtl - margin) * 1000;
    if (stamp !== null) {
      token.p_exp = input.p_exp;
      token.p_sig = input.p_sig;
      token.posterUsableUntilMs = stamp;
    }
  }
  const renditions = sanitizeRenditions(input.renditions);
  if (renditions) token.renditions = renditions;
  return token;
}

/**
 * Tokens minted by the Home aggregator together with the row they belong to
 * (lib/homeAggregatorClient.ts): the row then asks this cache and finds them, so showing the
 * row costs no second request. They are stamped here, with the payload's own `ttl`, at the
 * moment the page arrived (the caller runs inside the page loader). A token that is not
 * usable (malformed, already expiring) is ignored rather than trusted.
 */
export function primePlaybackTokens(
  tokens: Record<string, ShortPlaybackTokenInput>,
  ttls: ShortPlaybackTokenTtls = {},
  receivedAtMs: number = Date.now()
): number {
  let primed = 0;
  for (const [id, input] of Object.entries(tokens)) {
    const token = input ? stampPlaybackToken(input, ttls, receivedAtMs) : null;
    if (token && isPlaybackTokenUsable(token, 'poster', receivedAtMs)) {
      playbackTokenCache.set(id, token);
      primed += 1;
    }
  }
  return primed;
}

/**
 * Drops every cached token. Called on sign-out and on an account switch: a token is
 * authorization minted for the account that asked for it, and leaving it in memory would
 * let whoever signs in next keep watching Shorts the previous session was cleared for
 * until it expired on its own.
 */
export function clearPlaybackTokenCache(): void {
  playbackTokenCache.clear();
  inFlightTokenRequests.clear();
}

/** `Retry-After` as the server sent it — seconds, or an HTTP date — in milliseconds from now. */
function retryAfterMsFrom(res: Response, nowMs: number): number | undefined {
  const header = res.headers.get('Retry-After');
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, at - nowMs) : undefined;
}

const stringIds = (value: unknown): string[] | null =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : null;

/**
 * `work`, unless `signal` aborts first. The session lookup that precedes the mint has no
 * timeout of its own — supabase-js waits for ever on a navigator lock another tab holds —
 * and an ask that never settles is the one thing the feed's rules cannot heal: every re-ask
 * would join the same promise. The request's one deadline therefore covers it too.
 */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
      (error: unknown) => { signal.removeEventListener('abort', onAbort); reject(error); },
    );
  });
}

/**
 * The mint itself. `warm` names the ids (at most the active card and the next, and always a
 * subset of `shortIds`) whose first file the Worker pre-warms into the colo's cache while the
 * tokens travel back, so the swipe that follows starts from the edge rather than from R2.
 *
 * Bounded by a timeout of its own: iOS suspends an in-flight fetch when the page is sent to
 * the background and a dead socket after a Wi-Fi/4G handover can take minutes to fail. A
 * request that never settles used to leave its ids "asked" for ever, with no token, no
 * verdict and a black card.
 */
async function requestPlaybackTokens(shortIds: string[], warm: string[] = []): Promise<ShortPlaybackTokenBatch> {
  // One deadline for the whole request, the session lookup included (see untilAborted).
  const signal = timeoutSignal(SHORTS_PLAYBACK.tokenRequestTimeoutMs);
  let res: Response;
  try {
    const auth = await untilAborted(authHeader(), signal);
    res = await fetch(platformUrl('/api/shorts/playback-token'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...auth },
      body: JSON.stringify(warm.length > 0 ? { short_ids: shortIds, warm } : { short_ids: shortIds }),
      signal,
    });
  } catch {
    throw new ShortsPlaybackTokenError(0, undefined, signal.aborted);
  }
  // Stamped the moment the answer is here, before anything else is awaited: the lifetime
  // starts now on this device's clock, whatever that clock says.
  const receivedAtMs = Date.now();
  if (!res.ok) throw new ShortsPlaybackTokenError(res.status, retryAfterMsFrom(res, receivedAtMs));
  let body: {
    tokens?: Record<string, ShortPlaybackTokenInput>;
    ttl?: unknown;
    poster_ttl?: unknown;
    posterTtl?: unknown;
    refused?: unknown;
    undecided?: unknown;
  };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    // A 200 that is not JSON means the request was answered by something other than the
    // Worker — in practice the SPA shell, served by whatever handled the route instead. A body
    // the deadline cut off is not that: the headers came and the rest never did, which is no
    // answer at all (0), the status the feed asks again about on its own.
    throw signal.aborted ? new ShortsPlaybackTokenError(0, undefined, true) : new ShortsPlaybackTokenError(res.status);
  }
  const ttls: ShortPlaybackTokenTtls = { ttl: body.ttl, posterTtl: body.poster_ttl ?? body.posterTtl };
  const tokens: Record<string, ShortPlaybackToken> = {};
  for (const [id, input] of Object.entries(body.tokens ?? {})) {
    const token = input ? stampPlaybackToken(input, ttls, receivedAtMs) : null;
    if (token) tokens[id] = token;
  }
  const asked = new Set(shortIds);
  const declaredRefused = stringIds(body.refused);
  const declaredUndecided = stringIds(body.undecided);
  let refused: string[];
  let undecided: string[];
  if (declaredRefused || declaredUndecided) {
    // The Worker that tells the verdicts apart is also the one that records playback errors.
    workerRecordsPlaybackErrors = true;
    // A Worker that tells the two apart. Only what it positively refused is refused; an id
    // it listed as undecided — or forgot to list at all — is asked again, never written off.
    const no = new Set((declaredRefused ?? []).filter((id) => asked.has(id) && !tokens[id]));
    refused = shortIds.filter((id) => no.has(id));
    undecided = shortIds.filter((id) => !tokens[id] && !no.has(id));
  } else {
    // The answer of a Worker from before the verdict sets existed: silence meant refusal.
    refused = shortIds.filter((id) => !tokens[id]);
    undecided = [];
  }
  const batch: ShortPlaybackTokenBatch = {
    tokens, refused, undecided,
    ttl: ttlSeconds(ttls.ttl, SHORTS_PLAYBACK.tokenFallbackTtlSeconds) as number,
  };
  const posterTtl = ttlSeconds(ttls.posterTtl, null);
  if (posterTtl !== null) batch.posterTtl = posterTtl;
  const retryAfterMs = retryAfterMsFrom(res, receivedAtMs);
  if (retryAfterMs !== undefined) batch.retryAfterMs = retryAfterMs;
  return batch;
}

/**
 * One round trip per batch, not one per media request, with the server's verdicts kept
 * apart (ShortPlaybackTokenBatch). The Worker checks each id is actually visible to this
 * viewer before minting, so an unpublished short comes back refused and stays unplayable.
 *
 * Ids already holding a usable token are answered from memory without any request at all,
 * which is what makes REOPENING a Short instant rather than a round trip.
 *
 * A failure THROWS rather than resolving to an empty batch. Swallowing it is what turned a
 * misrouted `/api/shorts/*` (a dev server or a Pages route that never forwards to the
 * Worker) into a permanently black video with no spinner and no error: without a token
 * `shortMediaUrl` returns null, so the player had nothing to fail on and nothing to say.
 */
export async function fetchPlaybackTokenBatch(shortIds: string[], warm: string[] = []): Promise<ShortPlaybackTokenBatch> {
  const unique = Array.from(new Set(shortIds));
  const result: ShortPlaybackTokenBatch = {
    tokens: {}, refused: [], undecided: [], ttl: SHORTS_PLAYBACK.tokenFallbackTtlSeconds,
  };
  if (unique.length === 0) return result;

  const toMint: string[] = [];
  const pending: Array<Promise<ShortPlaybackTokenBatch>> = [];

  for (const id of unique) {
    const cached = playbackTokenCache.get(id);
    if (isPlaybackTokenUsable(cached)) {
      result.tokens[id] = cached;
      continue;
    }
    const inFlight = inFlightTokenRequests.get(id);
    if (inFlight) {
      pending.push(inFlight);
      continue;
    }
    toMint.push(id);
  }

  if (toMint.length > 0) {
    const minting = new Set(toMint);
    const request = requestPlaybackTokens(toMint, warm.filter((id) => minting.has(id))).then((batch) => {
      for (const [id, token] of Object.entries(batch.tokens)) playbackTokenCache.set(id, token);
      return batch;
    });
    for (const id of toMint) inFlightTokenRequests.set(id, request);
    // Cleanup rides on its own chain so it runs on success AND failure without turning a
    // rejection into an unhandled one for the callers below.
    void request
      .catch(() => undefined)
      .then(() => {
        for (const id of toMint) {
          if (inFlightTokenRequests.get(id) === request) inFlightTokenRequests.delete(id);
        }
      });
    pending.push(request);
  }

  if (pending.length === 0) return result;

  // A shared in-flight batch answers about more ids than this caller asked for: only this
  // caller's own ids are read out of it.
  const asked = new Set(unique);
  let first = true;
  for (const batch of await Promise.all(pending)) {
    for (const id of unique) {
      const token = batch.tokens[id];
      if (token) result.tokens[id] = token;
    }
    for (const id of batch.refused) if (asked.has(id) && !result.tokens[id] && !result.refused.includes(id)) result.refused.push(id);
    for (const id of batch.undecided) if (asked.has(id) && !result.tokens[id] && !result.undecided.includes(id)) result.undecided.push(id);
    if (batch.retryAfterMs !== undefined) result.retryAfterMs = Math.max(result.retryAfterMs ?? 0, batch.retryAfterMs);
    // Several answers were merged: the shortest lifetimes are the ones that hold for all.
    result.ttl = first ? batch.ttl : Math.min(result.ttl, batch.ttl);
    if (batch.posterTtl !== undefined) result.posterTtl = Math.min(result.posterTtl ?? batch.posterTtl, batch.posterTtl);
    first = false;
  }
  return result;
}

/**
 * The same, for the surfaces that only want the map (grids, posters, the admin panel): an
 * id the server refused or could not decide about is simply absent.
 */
export async function fetchPlaybackTokens(shortIds: string[], warm: string[] = []): Promise<Record<string, ShortPlaybackToken>> {
  if (shortIds.length === 0) return {};
  return (await fetchPlaybackTokenBatch(shortIds, warm)).tokens;
}

/**
 * Whether a token will still be accepted by the time the media request lands.
 *
 * Judged from the stamp written when the token arrived (`usableUntilMs`), never from `exp`
 * against this device's clock — a phone half an hour ahead used to find every fresh token
 * already expired and never played a single Short. The Worker answers an expired token with
 * a 403, not with anything the player can recover from on its own, so treating a token past
 * its stamp as absent is what makes the surrounding code re-mint instead of rendering a
 * dead <video>.
 *
 * Scope 'poster' is for surfaces that only paint a thumbnail: the day-long poster pair is
 * enough for them, and so is the playback pair while it lasts.
 */
export function isPlaybackTokenUsable(
  token: ShortPlaybackToken | undefined | null,
  scope: ShortTokenScope = 'playback',
  nowMs: number = Date.now()
): token is ShortPlaybackToken {
  if (!token || typeof token.exp !== 'number' || !Number.isFinite(token.exp) || typeof token.sig !== 'string' || !token.sig) {
    return false;
  }
  const playback = typeof token.usableUntilMs === 'number' && token.usableUntilMs > nowMs;
  if (scope === 'poster' && posterPairUsable(token, nowMs)) return true;
  return playback;
}

function posterPairUsable(token: ShortPlaybackToken, nowMs: number): boolean {
  return typeof token.p_exp === 'number'
    && typeof token.p_sig === 'string'
    && token.p_sig.length > 0
    && typeof token.posterUsableUntilMs === 'number'
    && token.posterUsableUntilMs > nowMs;
}

export type ShortMediaFailure = 'expired' | 'missing' | 'transient';

/**
 * Works out WHY the media request failed, which a <video> element will not tell you: its
 * `error` event carries a MediaError, never the HTTP status, so an expired token and a
 * deleted object look identical to the player. Getting this wrong is what turns "your
 * token aged out" into a permanent, and wrong, "video unavailable".
 *
 * Probed with a one-byte ranged GET rather than HEAD: the Worker's media route only
 * answers GET, and a range goes straight to R2 without touching the edge cache entry.
 * Bounded: the probe runs exactly when the network is broken, which is when a new fetch is
 * most likely to hang, and a hanging probe held the player's recovery lock for ever.
 */
export async function classifyShortMediaFailure(url: string): Promise<ShortMediaFailure> {
  try {
    const res = await fetch(platformUrl(url), {
      method: 'GET',
      headers: { Range: 'bytes=0-0' },
      signal: timeoutSignal(SHORTS_PLAYBACK.mediaProbeTimeoutMs),
    });
    if (res.status === 403) return 'expired';
    if (res.status === 404) return 'missing';
    if (res.status >= 500) return 'transient';
    // The bytes are reachable, so the failure was in decoding or in the connection, not in
    // authorization. A fresh token cannot help, but a retry might.
    return 'transient';
  } catch {
    return 'transient';
  }
}

/**
 * Builds a playback URL from an opaque R2 key. The database stores keys, never URLs, so
 * the delivery domain is a deployment concern rather than something baked into data.
 *
 * A thumbnail name is signed with the poster pair when the token carries a live one — the
 * media route accepts that scope for shorts/thumbnails/ keys only — so a card whose playback
 * token is being renewed keeps its still image instead of going black. Everything else, and
 * a thumbnail without a poster pair, uses the playback pair: closed when that has expired.
 */
export function shortMediaUrl(
  shortId: string,
  path: string | null,
  token: ShortPlaybackToken | undefined
): string | null {
  if (!path || !token) return null;
  const file = path.slice(path.lastIndexOf('/') + 1);
  if (!file) return null;
  const nowMs = Date.now();
  if (SHORT_THUMBNAIL_FILES.has(file) && posterPairUsable(token, nowMs)) {
    return mediaSrc(`/shorts-media/${shortId}/${encodeURIComponent(file)}?exp=${token.p_exp}&sig=${token.p_sig}`);
  }
  if (!isPlaybackTokenUsable(token, 'playback', nowMs)) return null;
  return mediaSrc(`/shorts-media/${shortId}/${encodeURIComponent(file)}?exp=${token.exp}&sig=${token.sig}`);
}

// --- Engagement -----------------------------------------------------------------------
/**
 * Sends one Short's batch. Through the Worker's queue when the server routes this account there
 * (lib/engagementPipeline.ts decides from its answers), straight to the database otherwise.
 *
 * Fire-and-forget by design: losing a batch of telemetry must never interrupt playback or
 * surface an error to someone who is just watching a video.
 */
export async function recordShortEngagement(
  shortId: string,
  events: ShortEngagementEvent[],
  surface: ShortsSurface
): Promise<void> {
  if (events.length === 0) return;
  if (engagementPipelineState() !== 'off') {
    // Nothing the queue would keep: neither the database nor this Worker has a use for it.
    const sendable = eventsForPipeline(events);
    if (sendable.length === 0) return;
    let token: string | undefined;
    try {
      token = (await supabase.auth.getSession()).data.session?.access_token;
    } catch {
      token = undefined;
    }
    if (token) {
      const batch = { shortId, surface, events: sendable };
      const id = crypto.randomUUID();
      const transport = { fetch: (...args: Parameters<typeof fetch>) => fetch(...args), now: Date.now };
      const outcome = await sendToPipeline(batch, token, id, transport);
      if (outcome === 'accepted' || outcome === 'drop') return;
      if (outcome === 'busy') {
        // Once more, a few seconds later, with the same id; then the batch is let go. Never
        // onto the direct RPC: a busy queue is the moment the database must be spared.
        setTimeout(() => { void sendToPipeline(batch, token, id, transport); }, busyRetryDelayMs());
        return;
      }
      // 'off': this account is not routed through the queue — the direct call below.
    }
  }
  await recordShortEngagementDirect(shortId, events, surface);
}

/**
 * What the database is sent: everything but `playback_error`. Those are observability for
 * the Worker (Analytics Engine, no row anywhere) and the RPC would only skip them — while
 * each one took a slot of the 25 events a batch may carry.
 */
function eventsForDatabase(events: ShortEngagementEvent[]): ShortEngagementEvent[] {
  return events.filter((event) => event.type !== 'playback_error');
}

/**
 * Whether the Worker this page talks to records `playback_error` (A10). The Worker before it —
 * the one in production on 2026-10-16 — skips the type event by event, and answers a batch made
 * only of them with a 400 after charging the account's engagement limiter (40 a minute, already
 * refusing about a third of the batches) for it: no telemetry, and real impressions and views
 * pushed towards a 429. Its mint answers without `refused`/`undecided`; the Worker that splits
 * those verdicts is the one that records the errors, so the first mint answer carrying them
 * turns the events on for the rest of the page's life.
 */
let workerRecordsPlaybackErrors = false;

/** Test-only: a page that has not yet heard from a verdict-aware Worker. */
export function resetWorkerCapabilitiesForTests(): void {
  workerRecordsPlaybackErrors = false;
}

/**
 * Whether a mint answer has told refusals apart from undecided ids yet: the same Worker (see
 * above). Until one has, a refusal is the older Worker's silence, which also covers a check
 * that merely failed.
 */
export function mintTellsVerdictsApart(): boolean {
  return workerRecordsPlaybackErrors;
}

/** What the Worker's queue is sent: everything, or everything but `playback_error` (see above). */
function eventsForPipeline(events: ShortEngagementEvent[]): ShortEngagementEvent[] {
  return workerRecordsPlaybackErrors ? events : eventsForDatabase(events);
}

async function recordShortEngagementDirect(
  shortId: string,
  events: ShortEngagementEvent[],
  surface: ShortsSurface
): Promise<void> {
  const stored = eventsForDatabase(events);
  if (stored.length === 0) return;
  const { error } = await supabase.rpc('shorts_record_engagement', {
    p_short_id: shortId,
    // The RPC takes jsonb; the generated Json type has an index signature our interface
    // deliberately does not, so this crosses that boundary explicitly.
    p_events: stored as unknown as Json,
    p_surface: surface,
  });
  if (error && import.meta.env.DEV) console.warn('shorts engagement failed', error);
}

/** The session's access token, read synchronously from where the auth client keeps it. */
function storedAccessToken(): string | null {
  for (const storage of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      const raw = storage().getItem(AUTH_STORAGE_KEY);
      const token = raw ? (JSON.parse(raw) as { access_token?: unknown }).access_token : null;
      if (typeof token === 'string' && token) return token;
    } catch {
      // Storage blocked, or not a session: try the next one.
    }
  }
  return null;
}

/**
 * The same batch as recordShortEngagement, for a page that is going away (hidden or closed).
 *
 * An ordinary request is cancelled when the page closes — Safari on the iPhone above all — and
 * since a Short's events are now sent once, as the viewer moves on, the batch of the Short
 * being watched when the app is closed would be lost whole. This one leaves with `keepalive`,
 * which the browser completes on its own. The token is read synchronously: an asynchronous
 * read could resolve after the page is gone.
 */
export function recordShortEngagementOnExit(
  shortId: string,
  events: ShortEngagementEvent[],
  surface: ShortsSurface
): void {
  if (events.length === 0) return;
  const token = typeof window === 'undefined' ? null : storedAccessToken();
  // The page gets one request and no second chance, so the queue is used only once it has
  // already accepted a batch in this tab; until then, exactly the request this always sent.
  if (token && engagementPipelineState() === 'serving') {
    const sendable = eventsForPipeline(events);
    if (sendable.length === 0) return;
    void sendToPipeline(
      { shortId, surface, events: sendable },
      token,
      crypto.randomUUID(),
      { fetch: (...args: Parameters<typeof fetch>) => fetch(...args), now: Date.now },
      { keepalive: true },
    ).catch(() => undefined);
    return;
  }
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!token || !url || !key) {
    void recordShortEngagementDirect(shortId, events, surface);
    return;
  }
  const stored = eventsForDatabase(events);
  if (stored.length === 0) return;
  void fetch(`${url}/rest/v1/rpc/shorts_record_engagement`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ p_short_id: shortId, p_events: stored, p_surface: surface }),
  }).catch(() => undefined);
}

// Writes go through the Worker's rate-limited /api/social/short-like and
// /api/social/short-save routes (production hardening) rather than straight to
// Supabase — see worker/index.ts handleSocialToggle. The Worker tolerates the
// desired state already holding (an existing row, or nothing to delete) as
// success, so a double-tap or retry converges safely without a special case here.
export async function toggleShortLike(shortId: string, liked: boolean): Promise<void> {
  await socialApi.shortLike(shortId, liked);
}

export async function toggleShortSave(shortId: string, saved: boolean): Promise<void> {
  await socialApi.shortSave(shortId, saved);
}

export async function toggleShortRepost(shortId: string, reposted: boolean): Promise<void> {
  await socialApi.shortRepost(shortId, reposted);
}

export async function setShortNotInterested(shortId: string, value = true): Promise<void> {
  const { error } = await supabase.rpc('shorts_set_not_interested', {
    p_short_id: shortId,
    p_value: value,
  });
  if (error) throw error;
}

export async function reportShort(shortId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('shorts_report', { p_short_id: shortId, p_reason: reason });
  if (error) throw error;
}

// --- Creator studio -------------------------------------------------------------------
export async function fetchMyPageShorts(businessPageId: string): Promise<ShortStudioItem[]> {
  const { data, error } = await supabase.rpc('shorts_my_page_shorts', {
    p_business_page_id: businessPageId,
    p_limit: 60,
  });
  if (error) throw error;
  return (data ?? []) as unknown as ShortStudioItem[];
}

export async function publishShort(input: {
  shortId: string;
  caption: string | null;
  category: string | null;
  countryId: string | null;
  // "private" removed 2026-10-09; see the note in ShortComposer. The database still accepts the
  // value for the one Short that predates the removal, but nothing here can send it any more.
  visibility: 'public' | 'followers';
  language: string | null;
  /** Required (Paths). Validated and normalised again by the database. */
  hashtags: string[];
  routePhrase: string;
}): Promise<{ status: string; moderation_status: string }> {
  const { data, error } = await supabase.rpc('shorts_publish', {
    p_short_id: input.shortId,
    p_caption: input.caption,
    p_category: input.category,
    p_country_id: input.countryId,
    p_visibility: input.visibility,
    p_language: input.language,
    p_hashtags: input.hashtags,
    p_route_phrase: input.routePhrase,
  });
  if (error) throw error;
  return data as unknown as { status: string; moderation_status: string };
}

/**
 * Through the Worker rather than straight to the RPC: the RPC soft-deletes the row and
 * reports which objects that orphaned, and only the Worker can act on that report — it
 * holds the R2 binding. Calling the RPC from here deletes the Short but keeps paying
 * for its video.
 */
export async function deleteShort(shortId: string): Promise<void> {
  const res = await fetch(platformUrl('/api/shorts/delete'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
    body: JSON.stringify({ short_id: shortId }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({} as { error?: string }));
    throw new Error(body.error || 'Não foi possível eliminar o Short.');
  }
}

export async function fetchCreatorAnalytics(businessPageId: string, days = 30): Promise<unknown> {
  const { data, error } = await supabase.rpc('shorts_creator_analytics', {
    p_business_page_id: businessPageId,
    p_days: days,
  });
  if (error) throw error;
  return data;
}

// --- Admin / moderation ---------------------------------------------------------------
export interface ShortsAdminRow {
  id: string;
  caption: string | null;
  status: string;
  moderation_status: string;
  moderation_reason: string | null;
  failure_reason: string | null;
  visibility: string;
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
  playback_type: 'mp4' | 'hls';
  poster_path: string | null;
  video_path: string | null;
  source_size_bytes: number | null;
  processed_size_bytes: number | null;
  views_count: number;
  impressions_count: number;
  likes_count: number;
  comments_count: number;
  shares_count: number;
  quality_score: number;
  exploration_stage: number;
  reports_count: number;
  pending_reports: number;
  business_page_id: string;
  page_name: string | null;
  page_suspended: boolean;
  author_user_id: string | null;
  author_name: string | null;
  created_at: string;
  published_at: string | null;
  deleted_at: string | null;
}

export async function fetchShortsAdminList(filters: {
  status?: string | null;
  moderationStatus?: string | null;
  businessPageId?: string | null;
  search?: string | null;
  limit?: number;
  offset?: number;
}): Promise<{ total: number; items: ShortsAdminRow[] }> {
  const { data, error } = await supabase.rpc('shorts_admin_list', {
    p_status: filters.status ?? null,
    p_moderation_status: filters.moderationStatus ?? null,
    p_business_page_id: filters.businessPageId ?? null,
    p_search: filters.search ?? null,
    p_limit: filters.limit ?? 25,
    p_offset: filters.offset ?? 0,
  });
  if (error) throw error;
  return (data ?? { total: 0, items: [] }) as unknown as { total: number; items: ShortsAdminRow[] };
}

export type ShortModerationDecision = 'approve' | 'reject' | 'remove' | 'review' | 'restore';

export async function moderateShort(
  shortId: string, decision: ShortModerationDecision, reason?: string
): Promise<void> {
  const { error } = await supabase.rpc('shorts_admin_moderate', {
    p_short_id: shortId,
    p_decision: decision,
    p_reason: reason ?? null,
  });
  if (error) throw error;
}

export async function setShortsPageSuspension(
  businessPageId: string, suspended: boolean, reason?: string
): Promise<void> {
  const { error } = await supabase.rpc('shorts_admin_set_page_suspension', {
    p_business_page_id: businessPageId,
    p_suspended: suspended,
    p_reason: reason ?? null,
    p_daily_upload_limit: null,
    p_monthly_upload_limit: null,
  });
  if (error) throw error;
}

export async function retryShortProcessing(shortId: string): Promise<void> {
  const { error } = await supabase.rpc('shorts_admin_retry_processing', { p_short_id: shortId });
  if (error) throw error;
}

export async function fetchShortsOverview(): Promise<unknown> {
  const { data, error } = await supabase.rpc('shorts_admin_overview');
  if (error) throw error;
  return data;
}

export async function updateShortsSettings(patch: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase.rpc('shorts_admin_update_settings', {
    p_patch: patch as Json,
  });
  if (error) throw error;
  return data;
}
