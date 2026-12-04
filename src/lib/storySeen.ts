/**
 * The stories this device has already opened, so the Home strip can open on the newest story
 * the member has NOT seen yet (the owner, 2026-10-08: "a mais recente fica no centro, se ainda
 * não foi visualizada").
 *
 * Per device for now: the server keeps its own per-viewer record (turismo_post_views, written by
 * increment_turismo_views), but no client can read it. Story ids and the time they were opened,
 * nothing else; pruned once a story could no longer be live (stories last 48 h) and capped, and
 * only ever used to choose which card the strip centres.
 */

const KEY = 'himmih.stories.seen.v1';
/** A little past a story's 48 h life. */
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_IDS = 500;

/** Bumps when this device marks a story seen — Avatar rings subscribe. */
let seenEpoch = 0;
const seenListeners = new Set<() => void>();

function bumpSeenEpoch(): void {
  seenEpoch += 1;
  for (const listener of seenListeners) listener();
}

/** React `useSyncExternalStore` — re-draw rings when a story is opened on this device. */
export function subscribeStorySeen(onStoreChange: () => void): () => void {
  seenListeners.add(onStoreChange);
  return () => {
    seenListeners.delete(onStoreChange);
  };
}

export function getStorySeenEpoch(): number {
  return seenEpoch;
}

function readSeen(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [id, at] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof at === 'number' && Number.isFinite(at) && id.length <= 64) out[id] = at;
    }
    return out;
  } catch {
    return {};
  }
}

/** Notes that this device has shown story `id` (StoryLightbox, on every story it shows). */
export function markStorySeen(id: string): void {
  if (!id || id.length > 64) return;
  try {
    const now = Date.now();
    const seen = readSeen();
    seen[id] = now;
    const kept = Object.entries(seen)
      .filter(([, at]) => now - at < KEEP_MS)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_IDS);
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
    bumpSeenEpoch();
  } catch {
    // Storage unavailable or full: the strip then simply opens on the newest story.
  }
}

/** The stories this device has shown in the last few days. */
export function seenStoryIds(): ReadonlySet<string> {
  const now = Date.now();
  return new Set(
    Object.entries(readSeen())
      .filter(([, at]) => now - at < KEEP_MS)
      .map(([id]) => id),
  );
}

export type StoryRingState = 'none' | 'unseen' | 'seen';

/**
 * Live-story ring for one author: colourful (`unseen`) until THIS device has opened
 * every id in `storyIds`. Mute only when the set is non-empty and fully seen.
 * Opening one story of many must leave the ring colourful.
 */
export function ringStateForStoryIds(
  storyIds: readonly string[] | null | undefined,
  seen: ReadonlySet<string> = seenStoryIds(),
): StoryRingState {
  if (!storyIds?.length) return 'none';
  return storyIds.every((id) => seen.has(id)) ? 'seen' : 'unseen';
}

/**
 * The story the strip opens on: the newest one not in `seen`, or the newest of all once every
 * one has been seen. `undefined` only for an empty list.
 */
export function pickHomeStory(
  stories: readonly { id: string; created_at: string }[],
  seen: ReadonlySet<string>,
): string | undefined {
  const at = (story: { created_at: string }) => Date.parse(story.created_at) || 0;
  let newest: { id: string; created_at: string } | undefined;
  let newestUnseen: { id: string; created_at: string } | undefined;
  for (const story of stories) {
    if (!newest || at(story) > at(newest)) newest = story;
    if (!seen.has(story.id) && (!newestUnseen || at(story) > at(newestUnseen))) newestUnseen = story;
  }
  return (newestUnseen ?? newest)?.id;
}
