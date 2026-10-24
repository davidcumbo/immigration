import React, { useEffect, useState } from 'react';
import { ApprovedStamp } from './ui/ApprovedStamp';
import { claimWelcomeStamp } from '../lib/welcomeStamp';

/**
 * A new member's welcome: the APPROVED! stamp comes down in the middle of the screen, once
 * (lib/welcomeStamp.ts decides when). Over every other layer of the app (the owner: "por sobre tudo"):
 * a new member's first visit on a phone also opens the install sheet (z-[200]), and below it the stamp
 * came down blurred behind the sheet's backdrop — seen in production, 2026-10-24. It never takes a
 * tap, and `aria-hidden` keeps the full-screen layer out of the global scroll lock, which arms on any
 * visible `fixed inset-0 z-*` layer.
 */
export function WelcomeStamp({ userId }: { userId: string }) {
  const [stamped, setStamped] = useState(false);
  // Turned on after the first paint: the stamp plays on an off → on change, never on arrival.
  useEffect(() => {
    if (claimWelcomeStamp(userId)) setStamped(true);
  }, [userId]);
  return (
    <div className="pointer-events-none fixed inset-0 z-[11000]" aria-hidden="true">
      <ApprovedStamp active={stamped} />
    </div>
  );
}
