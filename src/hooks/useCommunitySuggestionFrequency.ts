import { useDiscoveryMix } from './useDiscoveryMix';

/**
 * Whether the community rail may be shown right now. The people rail's twin — see
 * hooks/usePeopleSuggestionFrequency.ts: one budget answers both, and the Shorts player asks
 * the same question through the same hook.
 */
export function useCommunitySuggestionFrequency(viewerId: string | undefined, enabled: boolean) {
  const mix = useDiscoveryMix({ viewerId, enabled });
  return {
    joinedToday: mix.profile.joinedToday,
    budget: mix.budget,
    enabled: enabled && mix.ready && mix.cooldownReady('communities'),
  };
}
