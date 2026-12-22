/** Decide whether an AI comment verdict hides and/or queues. Pure; the RPC applies it. */

export type EnforceVerdict = 'safe' | 'flagged' | 'review_required';

export function moderationEnforcePlan(verdict: EnforceVerdict): {
  hide: boolean;
  queue: boolean;
} {
  if (verdict === 'flagged') return { hide: true, queue: true };
  if (verdict === 'review_required') return { hide: false, queue: true };
  return { hide: false, queue: false };
}

export function moderationEnforceReason(verdict: EnforceVerdict, categories: readonly string[]): string {
  const cats = categories.map((c) => c.trim()).filter(Boolean).slice(0, 8);
  const base = `ai_${verdict}`;
  if (cats.length === 0) return base;
  return `${base}:${cats.join(',')}`.slice(0, 500);
}
