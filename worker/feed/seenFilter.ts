/**
 * Seen filtering + delivery decay for the Aggregator read path.
 *
 * Shorts: never repeat once in the seen set.
 * Posts: allow up to 3 deliveries; score decays on re-show; after 3, exclude.
 * Low-value kill: dwell < 500ms with seen_count >= 2 → drop from home inbox (caller ZREMs).
 */

export type SeenCandidate = {
  id: string;
  kind: 'post' | 'short' | 'story' | 'ad';
  /** Initial rank score before decay (FYP relevance or recency-derived). */
  score: number;
  /** How many times this viewer was already delivered this id (0 if unknown). */
  seenCount: number;
  alreadySeen: boolean;
};

export type SeenFilterOptions = {
  /** Max deliveries for posts before hard exclude (default 3). */
  maxPostAppearances?: number;
  /** Decay multipliers by appearance index (0-based). Defaults: 1, 0.4, 0.1. */
  postDecay?: readonly number[];
};

export type FilteredCandidate = SeenCandidate & { scoreFinal: number; excluded: boolean; reason?: string };

const DEFAULT_DECAY = [1, 0.4, 0.1] as const;

export function filterSeenCandidates(
  candidates: readonly SeenCandidate[],
  opts: SeenFilterOptions = {},
): FilteredCandidate[] {
  const maxPost = Math.max(1, opts.maxPostAppearances ?? 3);
  const decay = opts.postDecay ?? DEFAULT_DECAY;
  return candidates.map((c) => {
    if (c.kind === 'short' && c.alreadySeen) {
      return { ...c, scoreFinal: 0, excluded: true, reason: 'short_seen' };
    }
    if (c.kind === 'story' && c.alreadySeen) {
      return { ...c, scoreFinal: 0, excluded: true, reason: 'story_seen' };
    }
    if (c.kind === 'post') {
      if (c.seenCount >= maxPost) {
        return { ...c, scoreFinal: 0, excluded: true, reason: 'post_cap' };
      }
      const factor = decay[Math.min(c.seenCount, decay.length - 1)] ?? 0.1;
      return { ...c, scoreFinal: c.score * factor, excluded: false };
    }
    return { ...c, scoreFinal: c.score, excluded: false };
  }).filter((c) => !c.excluded);
}

/** Age decay: score_final = score_initial / (age_hours + 1). */
export function applyAgeDecay(score: number, ageHours: number): number {
  const age = Number.isFinite(ageHours) && ageHours >= 0 ? ageHours : 0;
  return score * (1 / (age + 1));
}

/** Posts older than 48h drop unless viral (commentsLastHour > 50). */
export function isEligibleByAge(ageHours: number, commentsLastHour: number): boolean {
  if (ageHours <= 48) return true;
  return commentsLastHour > 50;
}

/** Kill low-value: dwell < 500ms and seen at least twice. */
export function shouldKillLowValue(dwellMs: number, seenCount: number): boolean {
  return dwellMs < 500 && seenCount >= 2;
}
