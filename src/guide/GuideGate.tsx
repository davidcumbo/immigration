import { lazy, Suspense, useEffect, useState } from 'react';
import { guideFinished, readLocalGuide } from './core';

const GuideHost = lazy(() => import('./GuideHost'));

/** After the app has settled: the guide never competes with the first screen for the network. */
const SETTLE_MS = 1200;

/**
 * Whether the first-visit guide loads at all. A member whose every chapter is done on this device
 * downloads nothing of it — no code, no request. Anyone else gets it once the app has settled, and
 * the guide itself asks the database where they are (GuideHost.tsx).
 */
export function GuideGate({ userId }: { userId: string }) {
  const [load, setLoad] = useState(false);

  useEffect(() => {
    setLoad(false);
    if (guideFinished(readLocalGuide(userId))) return;
    const timer = window.setTimeout(() => setLoad(true), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [userId]);

  if (!load) return null;
  return (
    <Suspense fallback={null}>
      <GuideHost key={userId} userId={userId} />
    </Suspense>
  );
}
