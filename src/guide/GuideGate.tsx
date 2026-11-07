import { Suspense, useEffect, useState, type ComponentType, type LazyExoticComponent } from 'react';
import { guideFinished, readLocalGuide, type GuideChapterName } from './core';

/** After the app has settled: the guide never competes with the first screen for the network. */
const SETTLE_MS = 1200;

/**
 * Whether a product's first-visit guide loads at all. A member whose every chapter of THAT product is
 * done on this device downloads nothing of it — no code, no request. Anyone else gets it once the app
 * has settled, and the guide itself asks the database where they are. Each product passes its own lazy
 * guide (the social app's, HIMMIH Ads', HIMMIH Business').
 */
export function GuideGate({ storageId, chapterNames, Guide }: {
  storageId: string;
  chapterNames: readonly GuideChapterName[];
  Guide: LazyExoticComponent<ComponentType<{ storageId: string }>>;
}) {
  const [load, setLoad] = useState(false);

  useEffect(() => {
    setLoad(false);
    if (guideFinished(readLocalGuide(storageId), chapterNames)) return;
    const timer = window.setTimeout(() => setLoad(true), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [chapterNames, storageId]);

  if (!load) return null;
  return (
    <Suspense fallback={null}>
      <Guide key={storageId} storageId={storageId} />
    </Suspense>
  );
}
