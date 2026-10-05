/**
 * Playback facts — "may this video be played, and whose is it" — for Shorts and video
 * stories, cached so that minting playback tokens stops being a database query per video.
 *
 * WHERE THE LOAD WAS. Serving a video's bytes never touched Postgres: the media routes verify
 * an HMAC and read R2 behind the edge cache. What did touch it was the token mint that every
 * viewer performs before watching — one visibility query PER SHORT, per viewer, per feed
 * window. For a catalogue everybody scrolls through, that is the same handful of rows read
 * over and over, and it grows with the audience rather than with the content.
 *
 * WHAT IS CACHED, AND WHY IT IS SAFE TO SHARE. Only the part of the answer that is identical
 * for every caller: whether the video is published and public, and who its author is. That
 * is the cacheability rule this whole directory follows — a global key holds *what the data
 * is*, never *whether this caller may have it*. The per-viewer part (has this viewer blocked
 * the author, or been blocked by them) is NOT in the entry and is applied by the caller
 * after the cache answers, exactly as feed pages and story comments do.
 *
 * Anything that is not plainly public — a followers-only Short, a draft its own author is
 * previewing, a row a moderator is inspecting — is reported as "not a shared fact" and the
 * caller falls back to the per-viewer database check it always used. The cache can therefore
 * only ever say yes to something every signed-in user may watch.
 *
 * STALENESS IS BOUNDED AND SMALL. An entry lives a minute. A takedown therefore stops NEW
 * tokens within a minute — against a token lifetime of thirty minutes or more, which was
 * already the real bound on how long a removed video stays playable for someone holding one.
 *
 * FAIL OPEN TO THE DATABASE, NEVER TO "ALLOWED". A cache error is a miss; a loader error
 * propagates to the caller, which treats the ids as undecided. Nothing here can turn an
 * unknown video into a playable one.
 */
import { cacheGet, cacheSet } from './cache';
import type { RedisEnv } from './redis';
import { TTL } from './ttl';

export interface PlaybackFact {
  /** Published, approved and public: watchable by any signed-in viewer not blocked. */
  playable: boolean;
  /** The author, for the per-viewer block check. Null only when not playable. */
  author: string | null;
}

export function isPlaybackFact(value: unknown): value is PlaybackFact {
  if (typeof value !== 'object' || value === null) return false;
  const fact = value as Record<string, unknown>;
  return typeof fact.playable === 'boolean'
    && (fact.author === null || typeof fact.author === 'string')
    // A playable entry without an author could not be block-checked; refuse the shape.
    && (!fact.playable || typeof fact.author === 'string');
}

export interface PlaybackFactSource {
  /** Stable metric name — a constant, never interpolated with an id. */
  resource: string;
  keyFor: (id: string) => string;
  /**
   * The authoritative read for the ids the cache did not hold, in ONE round trip. Must
   * return a fact only for ids that are publicly playable; an id absent from the result is
   * recorded as "not a shared fact" (and briefly remembered, so a client asking about a
   * removed video over and over does not reach the database each time).
   *
   * Must be viewer-independent: what it returns is stored for everyone.
   */
  loadMissing: (ids: string[]) => Promise<Map<string, PlaybackFact>>;
}

const NOT_SHARED: PlaybackFact = Object.freeze({ playable: false, author: null });

/**
 * Facts for a batch of ids: the cache for what it has, one database round trip for the
 * rest. Every requested id is present in the result.
 */
export async function loadPlaybackFacts(
  env: RedisEnv, ids: string[], source: PlaybackFactSource,
): Promise<Map<string, PlaybackFact>> {
  const unique = Array.from(new Set(ids));
  const facts = new Map<string, PlaybackFact>();
  if (unique.length === 0) return facts;

  const cached = await Promise.all(
    unique.map((id) => cacheGet(env, source.keyFor(id), isPlaybackFact, source.resource)),
  );
  const missing: string[] = [];
  unique.forEach((id, index) => {
    const hit = cached[index];
    if (hit) facts.set(id, hit);
    else missing.push(id);
  });
  if (missing.length === 0) return facts;

  const loaded = await source.loadMissing(missing);
  await Promise.all(missing.map((id) => {
    const fact = loaded.get(id) ?? NOT_SHARED;
    facts.set(id, fact);
    // The negative entry is held for less time than a real one: a video that was just
    // published must not stay "unknown" for as long as a known one stays known.
    return cacheSet(
      env, source.keyFor(id), fact,
      fact.playable ? TTL.PLAYBACK_FACT : TTL.PLAYBACK_FACT_NEGATIVE, source.resource,
    );
  }));
  return facts;
}
