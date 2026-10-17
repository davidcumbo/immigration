import { useEffect, useState } from 'react';

/**
 * Whether the clock is still before `deadline` (epoch ms) — and a render the moment it no longer
 * is, so a limit that only time crosses (an answer growing too old to rely on) is applied then,
 * not whenever something else happens to render the component next. A timer that fires early by
 * the clock (the system clock was set back meanwhile) waits again for what is left.
 */
export function useBefore(deadline: number): boolean {
  const [, passed] = useState(0);
  const before = Date.now() < deadline;
  useEffect(() => {
    if (!before) return;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      const left = deadline - Date.now();
      if (left > 0) timer = setTimeout(wait, left);
      else passed((count) => count + 1);
    };
    wait();
    return () => clearTimeout(timer);
  }, [before, deadline]);
  return before;
}
