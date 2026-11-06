/**
 * How long until an allowance resets, in the chat's short form ("45min", "3h", "2d"); '' once passed.
 * Framework-free: the chat on immitrip.com and HIMMIH Business both use it (src/panfiloChat).
 */
export function formatResetCountdown(resetsAt: string | null, now = Date.now()): string {
  if (!resetsAt) return '';
  const diffMs = new Date(resetsAt).getTime() - now;
  if (!Number.isFinite(diffMs) || diffMs <= 0) return '';
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < 60) return `${diffMin}min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 48) return `${diffH}h`;
  const diffD = Math.round(diffH / 24);
  return `${diffD}d`;
}
