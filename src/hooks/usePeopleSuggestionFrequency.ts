import { useDiscoveryMix } from './useDiscoveryMix';

/**
 * Whether the people rail may be shown right now.
 *
 * It used to own its own cadence: a daily count query of its own, a policy table keyed on how
 * many people the viewer accompanies, a cooldown of its own. All of that is now one answer for
 * the whole platform (hooks/useDiscoveryMix.ts) — the rail asks, and the budget decides, from
 * the same inputs that place suggested posts, story rows and the Shorts strip.
 *
 * Kept as its own hook because Home, Shorts, Stories and Search all ask the question and
 * none should have to know how it is answered.
 */
export function usePeopleSuggestionFrequency(viewerId: string | undefined, enabled: boolean) {
  const mix = useDiscoveryMix({ viewerId, enabled });
  return {
    budget: mix.budget,
    enabled: enabled && mix.ready && mix.cooldownReady('people'),
  };
}
