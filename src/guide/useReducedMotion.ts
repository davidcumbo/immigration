import { useSyncExternalStore } from 'react';
import { prefersReducedMotion, subscribeReduceMotion } from '../lib/reduceMotion';

/**
 * The member's "reduce motion", as every app on the platform stores it (src/lib/reduceMotion.ts): the
 * device's setting or the switch in Acessibilidade. For HIMMIH Ads and Business, which have no
 * PlatformMotion provider; the social app uses its own (usePlatformReducedMotion).
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduceMotion, prefersReducedMotion, () => false);
}
