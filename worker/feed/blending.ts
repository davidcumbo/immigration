/**
 * Home page blending — interleave following / FYP / shorts / ads into one page.
 *
 * First payload slot is always the stories tray (when any stories exist). The rest follows
 * a fixed 10-slot pattern so suggested content and ads never crowd out the following inbox,
 * and a cold viewer (empty home) is filled from FYP + trending instead of an empty column.
 *
 * IDs only — hydration happens after blending (post:data / feed_hydrate_posts).
 */

export type BlendKind = 'home' | 'fyp' | 'short' | 'ad' | 'story_tray';

export type BlendItem =
  | { kind: 'story_tray'; storyIds: string[] }
  | { kind: 'home' | 'fyp' | 'short' | 'ad'; id: string };

/**
 * Default 10-item page pattern (after the optional story tray).
 * Ratios: 1 FYP after every 4 home; 1 ad every ~5 content slots; 1 short every ~6.
 */
export const BLEND_PATTERN: ReadonlyArray<Exclude<BlendKind, 'story_tray'>> = [
  'home', 'home', 'home', 'home', 'fyp', 'ad', 'home', 'home', 'home', 'short',
];

export type BlendInput = {
  homeIds: readonly string[];
  fypIds: readonly string[];
  shortIds: readonly string[];
  adIds: readonly string[];
  storyIds?: readonly string[];
  /** When home is empty, fill leftover slots from these (trending / cold-start). */
  fallbackIds?: readonly string[];
  pageSize?: number;
};

/**
 * Build one blended page. Skips a pattern slot when that source is exhausted; never
 * duplicates an id already placed on the page.
 */
export function blendFeedPage(input: BlendInput): BlendItem[] {
  const pageSize = Math.max(1, Math.min(50, Math.trunc(input.pageSize ?? 10)));
  const home = [...input.homeIds];
  const fyp = [...input.fypIds];
  const shorts = [...input.shortIds];
  const ads = [...input.adIds];
  const fallback = [...(input.fallbackIds ?? [])];
  const used = new Set<string>();
  const out: BlendItem[] = [];

  const storyIds = (input.storyIds ?? []).filter((id) => typeof id === 'string' && id.length > 0);
  if (storyIds.length > 0) {
    out.push({ kind: 'story_tray', storyIds: [...storyIds] });
  }

  const take = (kind: Exclude<BlendKind, 'story_tray'>, pool: string[]): boolean => {
    while (pool.length > 0) {
      const id = pool.shift()!;
      if (used.has(id)) continue;
      used.add(id);
      out.push({ kind, id });
      return true;
    }
    return false;
  };

  const pattern = BLEND_PATTERN;
  let patternIndex = 0;
  while (out.filter((item) => item.kind !== 'story_tray').length < pageSize && patternIndex < pattern.length * 3) {
    const slot = pattern[patternIndex % pattern.length];
    patternIndex += 1;
    const pool = slot === 'home' ? home : slot === 'fyp' ? fyp : slot === 'short' ? shorts : ads;
    if (take(slot, pool)) continue;
    // Cold start / empty home: fill from FYP then fallback trending.
    if (slot === 'home') {
      if (take('fyp', fyp)) continue;
      if (take('home', fallback)) continue;
    }
  }

  // If still short (sparse sources), drain remaining pools in home → fyp → short order.
  while (out.filter((item) => item.kind !== 'story_tray').length < pageSize) {
    if (take('home', home)) continue;
    if (take('fyp', fyp)) continue;
    if (take('short', shorts)) continue;
    if (take('home', fallback)) continue;
    break;
  }

  return out;
}
