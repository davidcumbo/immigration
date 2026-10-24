import React, { useEffect, useState } from 'react';
import { ApprovedStamp } from './ui/ApprovedStamp';
import { claimWelcomeStamp } from '../lib/welcomeStamp';

/**
 * A new member's welcome: the APPROVED! stamp comes down in the middle of the screen, once
 * (lib/welcomeStamp.ts decides when). It never takes a tap, and `aria-hidden` keeps the full-screen
 * layer out of the global scroll lock, which arms on any visible `fixed inset-0 z-*` layer.
 */
export function WelcomeStamp({ userId }: { userId: string }) {
  const [stamped, setStamped] = useState(false);
  // Turned on after the first paint: the stamp plays on an off → on change, never on arrival.
  useEffect(() => {
    if (claimWelcomeStamp(userId)) setStamped(true);
  }, [userId]);
  return (
    <div className="pointer-events-none fixed inset-0 z-[130]" aria-hidden="true">
      <ApprovedStamp active={stamped} />
    </div>
  );
}
