import { useEffect, useState } from 'react';

/**
 * Whether the clock is still before `deadline` (epoch ms) — and a render the moment it no longer
 * is, so a limit that only time crosses (an answer growing too old to rely on) is applied then,
 * not whenever something else happens to render the component next.
 */
export function useBefore(deadline: number): boolean {
  const [, passed] = useState(0);
  const before = Date.now() < deadline;
  useEffect(() => {
    if (!before) return;
    const timer = setTimeout(() => passed((count) => count + 1), deadline - Date.now());
    return () => clearTimeout(timer);
  }, [before, deadline]);
  return before;
}
