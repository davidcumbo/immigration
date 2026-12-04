import { useDiscoveryMix } from './useDiscoveryMix';

/**
 * Whether group-topic rails may appear right now (Shorts / Stories / Search).
 * Same discovery budget as people and communities — surface key is `topics`.
 */
export function useTopicSuggestionFrequency(viewerId: string | undefined, enabled: boolean) {
  const mix = useDiscoveryMix({ viewerId, enabled });
  return {
    budget: mix.budget,
    enabled: enabled && mix.ready && mix.cooldownReady('topics'),
  };
}
