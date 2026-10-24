import { useEffect, useRef, useState } from 'react';

/**
 * How many times `active` has turned on since the component appeared — the viewer's taps. A
 * reaction already taken when it appears counts nothing, and undoing it counts nothing. Each new
 * count is a fresh play of whatever the caller draws (ReactionIcon, ApprovedStamp).
 */
export function useActivationPlays(active: boolean): number {
  const [plays, setPlays] = useState(0);
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) setPlays((count) => count + 1);
    wasActive.current = active;
  }, [active]);
  return plays;
}
