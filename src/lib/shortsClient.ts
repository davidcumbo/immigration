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

export interface ShortEngagementEvent {
  type:
    | 'impression' | 'view' | 'watch' | 'completed' | 'replayed' | 'skipped'
    | 'shared' | 'profile_visit' | 'followed' | 'not_interested';
  watch_ms?: number;
  percent?: number;
}

/** A playback token is minted per short and lives a couple of hours. */
export interface ShortPlaybackToken {
  exp: number;
  sig: string;
}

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
    const res = await fetch(`/api/shorts/viral?${params.toString()}`, {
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
  constructor(readonly status: number) {
    super(`playback-token request failed (${status})`);
    this.name = 'ShortsPlaybackTokenError';
  }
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
const inFlightTokenRequests = new Map<string, Promise<Record<string, ShortPlaybackToken>>>();

/** Drops a cached token so the next request re-mints it (used after a 403 on the media). */
export function invalidatePlaybackToken(shortId: string): void {
  playbackTokenCache.delete(shortId);
}

/**
 * Tokens minted by the Home aggregator together with the row they belong to
 * (lib/homeAggregatorClient.ts): the row then asks this cache and finds them, so showing the
 * row costs no second request. A token that is not usable (malformed, already expiring) is
 * ignored rather than trusted.
 */
export function primePlaybackTokens(tokens: Record<string, ShortPlaybackToken>): number {
  let primed = 0;
  for (const [id, token] of Object.entries(tokens)) {
    if (isPlaybackTokenUsable(token)) {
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

async function requestPlaybackTokens(shortIds: string[]): Promise<Record<string, ShortPlaybackToken>> {
  const res = await fetch('/api/shorts/playback-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
    body: JSON.stringify({ short_ids: shortIds }),
  });
  if (!res.ok) throw new ShortsPlaybackTokenError(res.status);
  let body: { tokens?: Record<string, ShortPlaybackToken> };
  try {
    body = (await res.json()) as { tokens?: Record<string, ShortPlaybackToken> };
  } catch {
    // A 200 that is not JSON means the request was answered by something other than the
    // Worker — in practice the SPA shell, served by whatever handled the route instead.
    throw new ShortsPlaybackTokenError(res.status);
  }
  return body.tokens ?? {};
}

/**
 * One round trip per batch, not one per media request. The Worker checks each id is
 * actually visible to this viewer before minting, so an unpublished short simply comes
 * back without a token and stays unplayable.
 *
 * Ids already holding a usable token are answered from memory without any request at all,
 * which is what makes REOPENING a Short instant rather than a round trip.
 *
 * A failure THROWS rather than resolving to `{}`. Swallowing it is what turned a
 * misrouted `/api/shorts/*` (a dev server or a Pages route that never forwards to the
 * Worker) into a permanently black video with no spinner and no error: without a token
 * `shortMediaUrl` returns null, so the player had nothing to fail on and nothing to say.
 */
export async function fetchPlaybackTokens(shortIds: string[]): Promise<Record<string, ShortPlaybackToken>> {
  if (shortIds.length === 0) return {};

  const unique = Array.from(new Set(shortIds));
  const result: Record<string, ShortPlaybackToken> = {};
  const toMint: string[] = [];
  const pending: Array<Promise<Record<string, ShortPlaybackToken>>> = [];

  for (const id of unique) {
    const cached = playbackTokenCache.get(id);
    if (isPlaybackTokenUsable(cached)) {
      result[id] = cached;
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
    const request = requestPlaybackTokens(toMint).then((minted) => {
      for (const [id, token] of Object.entries(minted)) playbackTokenCache.set(id, token);
      return minted;
    });
    for (const id of toMint) inFlightTokenRequests.set(id, request);
    // Cleanup rides on its own chain so it runs on success AND failure without turning a
    // rejection into an unhandled one for the callers below.
    void request
      .catch(() => ({}))
      .then(() => {
        for (const id of toMint) {
          if (inFlightTokenRequests.get(id) === request) inFlightTokenRequests.delete(id);
        }
      });
    pending.push(request);
  }

  if (pending.length === 0) return result;

  for (const batch of await Promise.all(pending)) {
    for (const id of unique) {
      const token = batch[id];
      if (token) result[id] = token;
    }
  }
  return result;
}

/**
 * Whether a token will still be accepted by the time the media request lands.
 *
 * Tokens live two hours. A feed left open longer than that, or a token handed over from a
 * profile grid rendered much earlier, is expired — and the Worker answers an expired token
 * with a 403, not with anything the player can recover from on its own. Treating it as
 * absent is what makes the surrounding code re-mint instead of rendering a dead <video>.
 */
export function isPlaybackTokenUsable(
  token: ShortPlaybackToken | undefined | null,
  nowMs: number = Date.now()
): token is ShortPlaybackToken {
  if (!token || typeof token.exp !== 'number' || typeof token.sig !== 'string' || !token.sig) {
    return false;
  }
  return token.exp - SHORTS_PLAYBACK.tokenSafetyMarginSeconds > nowMs / 1000;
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
 */
export async function classifyShortMediaFailure(url: string): Promise<ShortMediaFailure> {
  try {
    const res = await fetch(url, { method: 'GET', headers: { Range: 'bytes=0-0' } });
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
 */
export function shortMediaUrl(
  shortId: string,
  path: string | null,
  token: ShortPlaybackToken | undefined
): string | null {
  if (!path || !isPlaybackTokenUsable(token)) return null;
  const file = path.slice(path.lastIndexOf('/') + 1);
  if (!file) return null;
  return `/shorts-media/${shortId}/${encodeURIComponent(file)}?exp=${token.exp}&sig=${token.sig}`;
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
    let token: string | undefined;
    try {
      token = (await supabase.auth.getSession()).data.session?.access_token;
    } catch {
      token = undefined;
    }
    if (token) {
      const batch = { shortId, surface, events };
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

async function recordShortEngagementDirect(
  shortId: string,
  events: ShortEngagementEvent[],
  surface: ShortsSurface
): Promise<void> {
  const { error } = await supabase.rpc('shorts_record_engagement', {
    p_short_id: shortId,
    // The RPC takes jsonb; the generated Json type has an index signature our interface
    // deliberately does not, so this crosses that boundary explicitly.
    p_events: events as unknown as Json,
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
    void sendToPipeline(
      { shortId, surface, events },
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
  void fetch(`${url}/rest/v1/rpc/shorts_record_engagement`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ p_short_id: shortId, p_events: events, p_surface: surface }),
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
  const res = await fetch('/api/shorts/delete', {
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
