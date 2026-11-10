import { useEffect } from 'react';
import { enterShortsImmersive, leaveShortsImmersive } from '../lib/shortsImmersive';

/** Hide the phone status bar and keep the Short canvas edge-to-top while mounted. */
export function useShortsImmersive(): void {
  useEffect(() => {
    enterShortsImmersive();
    return () => leaveShortsImmersive();
  }, []);
}
