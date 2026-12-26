/**
 * The colo-local tier: Cloudflare's Cache API, in front of Workers KV.
 *
 * KV is global and billed per read; the Cache API is free and local to the data centre the
 * request landed in. For the aggregator's SHARED objects — candidate pools, ranker settings,
 * hydrated cards — a hit here costs nothing and ~1 ms, and KV becomes the warm layer behind it
 * rather than the per-request one. At 5 M people opening Home, that is the difference between a
 * KV read per card per viewer and a KV read per card per colo per minute.
 *
 * Entries are kept SHORT (a minute): the Cache API cannot be purged per key from here, so the
 * TTL is the staleness bound. Nothing per-viewer is ever stored under a shared name; per-viewer
 * entries carry the verified account id in their key (see keys.ts rule 2 for why that is the
 * one identifier allowed).
 *
 * Absent outside the Workers runtime (tests), every call is a miss and nothing breaks.
 */

const ORIGIN = 'https://feed.himmih.internal/';

function store(): Cache | null {
  // `caches` is a Workers global; vitest runs in Node, where it does not exist.
  const global = globalThis as { caches?: { default?: Cache } };
  return global.caches?.default ?? null;
}

function requestFor(name: string): Request {
  return new Request(ORIGIN + encodeURIComponent(name));
}

export async function coloGet<T>(name: string, validate: (value: unknown) => value is T): Promise<T | null> {
  const cache = store();
  if (!cache) return null;
  try {
    const hit = await cache.match(requestFor(name));
    if (!hit) return null;
    const value = (await hit.json()) as unknown;
    return validate(value) ? value : null;
  } catch {
    return null;
  }
}

export async function coloPut(name: string, value: unknown, ttlSeconds: number): Promise<void> {
  const cache = store();
  if (!cache) return;
  try {
    await cache.put(requestFor(name), new Response(JSON.stringify(value), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${Math.max(1, Math.trunc(ttlSeconds))}` },
    }));
  } catch {
    // A write that fails is a miss next time. Never an error for the request.
  }
}

export async function coloDelete(name: string): Promise<void> {
  const cache = store();
  if (!cache) return;
  try {
    await cache.delete(requestFor(name));
  } catch {
    // Same: best effort, and this colo only.
  }
}
