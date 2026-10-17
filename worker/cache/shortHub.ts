/**
 * The Paths hub of one Short — everything on the platform related to the video (jobs,
 * specialists, services, accommodation, community groups, articles, posts, events,
 * scholarships, other Shorts) — computed once per Short and shared by every viewer.
 *
 * TWO CACHED LAYERS, BOTH KEYED BY THE SHORT ONLY
 * -----------------------------------------------
 *   1. Context (TTL.SHORT_HUB_CONTEXT, one day): what the Short is about, from
 *      `get_cached_short_context` (which classifies on demand), plus the candidate refs the
 *      semantic index (AI Search) returns for it. It is the only place AI Search is called,
 *      at most once per Short per day.
 *   2. Hub (TTL.SHORT_HUB, one day — the owner's call, see ttl.ts for the accepted cost):
 *      the ranked sections from `get_cached_short_hub`, fed with the semantic refs from
 *      layer 1. The first viewer to open a Short's panel builds it; everyone after reads it.
 * A member scrolling Shorts never reaches either: the client asks only when the panel is
 * opened (see src/components/shorts/ShortCard.tsx).
 *
 * WHY ONE SHARED ENTRY IS SAFE
 * ----------------------------
 * Both RPCs are SECURITY DEFINER and viewer-independent by construction: they answer only
 * for a Short that is published, approved, not deleted and PUBLIC, and return only rows of
 * the search projection whose `visibility = 'public'` — the same set every signed-in member
 * can open. Nothing about the caller is read except "has a session". The per-viewer part —
 * blocking — is applied by the route AFTER the cache answers (handlePathsShortHub), exactly
 * as the feed, profile and story-comment routes do. Owner ids travel in the cached value only
 * so that check can run, and are stripped before the response leaves the Worker.
 *
 * FAIL SOFT
 * ---------
 * AI Search failing, timing out or switched off means an empty semantic list — the lexical
 * legs in SQL still answer. A database failure propagates: the route answers 503 and the
 * client shows the panel's offline state; nothing here invents content.
 */
import { cacheGetOrSet } from './cache';
import { cacheKeys } from './keys';
import { callJsonRpc, type RpcEnv } from './rpc';
import { TTL } from './ttl';
import { retrieveCandidates, type RetrievalEnv } from '../search/retrieval';
import type { SearchEntityType } from '../search/registry';

/** The document types the hub shows. Must match c_types in get_cached_short_hub. */
export const SHORT_HUB_TYPES = [
  'job', 'business', 'service', 'accommodation', 'community_group',
  'blog_post', 'post', 'event', 'scholarship', 'short',
] as const satisfies readonly SearchEntityType[];
export type ShortHubType = (typeof SHORT_HUB_TYPES)[number];

/**
 * At most this many semantic refs travel to the hub RPC. Bounded twice: the request body
 * through the shared-read coordinator is capped at 4 KiB (worker/index.ts), and the SQL
 * reads at most 40. ~70 bytes per ref × 30 stays well inside both.
 */
export const SHORT_HUB_MAX_SEMANTIC = 30;

export interface SemanticRef { t: ShortHubType; id: string; s: number }

export interface ShortContext {
  found: boolean;
  basis?: 'video' | 'publisher' | 'popular';
  query?: string | null;
  [key: string]: unknown;
}

export interface ShortContextEntry {
  context: ShortContext;
  semantic: SemanticRef[];
}

export interface ShortHubItem {
  t: ShortHubType;
  id: string;
  title: string;
  link: string;
  owner?: string;
  [key: string]: unknown;
}

export interface ShortHubSection { key: ShortHubType; items: ShortHubItem[] }

export interface ShortHubPayload {
  found: boolean;
  basis?: 'video' | 'publisher' | 'popular';
  sections?: ShortHubSection[];
  publisher?: { owner?: string; [key: string]: unknown } | null;
  short?: { id: string; author: string | null };
  [key: string]: unknown;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HUB_TYPE_SET = new Set<string>(SHORT_HUB_TYPES);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isShortContext(value: unknown): value is ShortContext {
  return isObject(value) && typeof value.found === 'boolean';
}

function isSemanticRef(value: unknown): value is SemanticRef {
  return isObject(value)
    && typeof value.t === 'string' && HUB_TYPE_SET.has(value.t)
    && typeof value.id === 'string' && UUID_RE.test(value.id)
    && typeof value.s === 'number' && Number.isFinite(value.s) && value.s >= 0 && value.s <= 8;
}

export function isShortContextEntry(value: unknown): value is ShortContextEntry {
  return isObject(value)
    && isShortContext(value.context)
    && Array.isArray(value.semantic)
    && value.semantic.length <= SHORT_HUB_MAX_SEMANTIC
    && value.semantic.every(isSemanticRef);
}

function isHubItem(value: unknown): value is ShortHubItem {
  return isObject(value)
    && typeof value.t === 'string' && HUB_TYPE_SET.has(value.t)
    && typeof value.id === 'string' && UUID_RE.test(value.id)
    && typeof value.title === 'string'
    && typeof value.link === 'string'
    && (value.owner === undefined || typeof value.owner === 'string');
}

export function isShortHubPayload(value: unknown): value is ShortHubPayload {
  if (!isObject(value) || typeof value.found !== 'boolean') return false;
  if (!value.found) return true;
  return Array.isArray(value.sections)
    && value.sections.every((section) => isObject(section)
      && typeof section.key === 'string' && HUB_TYPE_SET.has(section.key)
      && Array.isArray(section.items) && section.items.every(isHubItem));
}

/** Layer 1: what the Short is about, plus its semantic neighbours. */
export function loadShortContext(
  env: RpcEnv & RetrievalEnv,
  token: string,
  shortId: string,
): Promise<ShortContextEntry> {
  return cacheGetOrSet<ShortContextEntry>(env, {
    key: cacheKeys.shortHubContext(shortId),
    ttlSeconds: TTL.SHORT_HUB_CONTEXT,
    ttlForValue: (entry) => (entry.context.found ? TTL.SHORT_HUB_CONTEXT : TTL.SHORT_HUB_NEGATIVE),
    resource: 'short_hub_context',
    validate: isShortContextEntry,
    load: async () => {
      const context = await callJsonRpc(env, token, 'get_cached_short_context', {
        p_short_id: shortId,
      }, 'short_hub_context');
      if (!isShortContext(context)) throw new Error('short_hub_context_rpc_shape');

      let semantic: SemanticRef[] = [];
      const query = typeof context.query === 'string' ? context.query.trim() : '';
      if (context.found && query.length >= 4) {
        const outcome = await retrieveCandidates(env, {
          query,
          types: SHORT_HUB_TYPES,
          limit: 40,
        });
        semantic = (outcome?.candidates ?? [])
          .filter((candidate): candidate is SemanticRef =>
            HUB_TYPE_SET.has(candidate.t) && !(candidate.t === 'short' && candidate.id === shortId))
          .slice(0, SHORT_HUB_MAX_SEMANTIC)
          .map((candidate) => ({ t: candidate.t, id: candidate.id, s: Math.round(candidate.s * 1000) / 1000 }));
      }
      return { context, semantic };
    },
  });
}

/**
 * Layer 2: the ranked sections. Served stale for up to TTL.SHORT_HUB_STALE past its day while the
 * open that found it stale rebuilds it after the response (`background` = ctx.waitUntil), so only
 * the very first open of a Short ever waits for the build. A "not found" is never served stale.
 */
export function loadShortHub(
  env: RpcEnv & RetrievalEnv,
  token: string,
  shortId: string,
  background: (work: Promise<unknown>) => void,
): Promise<ShortHubPayload> {
  return cacheGetOrSet<ShortHubPayload>(env, {
    key: cacheKeys.shortHub(shortId),
    ttlSeconds: TTL.SHORT_HUB,
    ttlForValue: (payload) => (payload.found ? TTL.SHORT_HUB : TTL.SHORT_HUB_NEGATIVE),
    staleSeconds: (payload) => (payload.found ? TTL.SHORT_HUB_STALE : 0),
    background,
    resource: 'short_hub',
    validate: isShortHubPayload,
    load: async () => {
      const { context, semantic } = await loadShortContext(env, token, shortId);
      if (!context.found) return { found: false };
      const payload = await callJsonRpc(env, token, 'get_cached_short_hub', {
        p_short_id: shortId,
        p_semantic: semantic,
      }, 'short_hub');
      if (!isShortHubPayload(payload)) throw new Error('short_hub_rpc_shape');
      return payload;
    },
  });
}

/** Every user id the per-viewer block check has to see: item owners, the publisher, the author. */
export function shortHubOwnerIds(payload: ShortHubPayload): string[] {
  const ids = new Set<string>();
  for (const section of payload.sections ?? []) {
    for (const item of section.items) if (item.owner) ids.add(item.owner);
  }
  if (typeof payload.publisher?.owner === 'string') ids.add(payload.publisher.owner);
  return Array.from(ids);
}

/**
 * The viewer's copy: blocked owners' items removed, empty sections dropped, and every owner
 * id stripped — the client needs none of them, and they are not its business.
 */
export function shortHubForViewer(payload: ShortHubPayload, blocked: ReadonlySet<string>): ShortHubPayload {
  if (!payload.found) return { found: false };
  const sections = (payload.sections ?? [])
    .map((section) => ({
      key: section.key,
      items: section.items
        .filter((item) => !item.owner || !blocked.has(item.owner))
        .map(({ owner: _owner, ...rest }) => rest as ShortHubItem),
    }))
    .filter((section) => section.items.length > 0);
  let publisher: ShortHubPayload['publisher'] = null;
  if (payload.publisher && !(typeof payload.publisher.owner === 'string' && blocked.has(payload.publisher.owner))) {
    const { owner: _owner, ...rest } = payload.publisher;
    publisher = rest;
  }
  const { short: _short, ...rest } = payload;
  return { ...rest, publisher, sections };
}
