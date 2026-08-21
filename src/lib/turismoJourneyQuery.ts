import type { QueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { TurismoJourney, TurismoJourneyStep } from '../types/turismo';

export interface TurismoJourneyDetailData {
  journey: TurismoJourney;
  steps: TurismoJourneyStep[];
}

const JOURNEY_STALE_TIME = 30 * 60 * 1000;
const JOURNEY_CACHE_TIME = 24 * 60 * 60 * 1000;

export const turismoJourneyDetailKey = (journeyId: string, viewerId?: string | null) => (
  ['turismo', 'journey-detail', journeyId, viewerId || 'public'] as const
);

const byCreatedAt = (left: { created_at?: string | null }, right: { created_at?: string | null }) => (
  new Date(left.created_at || 0).getTime() - new Date(right.created_at || 0).getTime()
);

export async function fetchTurismoJourneyDetail(journeyId: string): Promise<TurismoJourneyDetailData | null> {
  // One nested request replaces the old list query + journey lookup + steps
  // query. PostgREST resolves both foreign-key relationships server-side.
  const { data, error } = await (supabase as any)
    .from('turismo_journeys')
    .select(`
      *,
      profiles:user_id (
        full_name,
        avatar_url
      ),
      turismo_journey_steps (
        *,
        turismo_journey_sub_steps (*)
      )
    `)
    .eq('id', journeyId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const steps: TurismoJourneyStep[] = (data.turismo_journey_steps || [])
    .map((step: any) => ({
      ...step,
      difficulty: Number(step.difficulty) || 3,
      position_x: Number(step.position_x) || 0,
      position_y: Number(step.position_y) || 0,
      connections: Array.isArray(step.connections) ? step.connections : [],
      turismo_journey_sub_steps: [...(step.turismo_journey_sub_steps || [])].sort(byCreatedAt),
    }))
    .sort(byCreatedAt);

  return {
    journey: {
      id: data.id,
      user_id: data.user_id,
      title: data.title,
      description: data.description || undefined,
      objective: data.objective || undefined,
      media_url: data.media_url || undefined,
      status: data.status === 'draft' ? 'draft' : 'published',
      created_at: data.created_at || undefined,
      updated_at: data.updated_at || undefined,
      user_name: data.profiles?.full_name || undefined,
      user_avatar: data.profiles?.avatar_url || undefined,
    },
    steps,
  };
}

export const turismoJourneyDetailQueryOptions = (journeyId: string, viewerId?: string | null) => ({
  queryKey: turismoJourneyDetailKey(journeyId, viewerId),
  queryFn: () => fetchTurismoJourneyDetail(journeyId),
  staleTime: JOURNEY_STALE_TIME,
  gcTime: JOURNEY_CACHE_TIME,
  retry: 1,
  // Fresh cache opens with zero requests. Once stale, the saved data still
  // paints immediately while a single background refresh updates it.
  refetchOnMount: true as const,
  refetchOnWindowFocus: false as const,
  refetchOnReconnect: false as const,
  networkMode: 'offlineFirst' as const,
});

export function updateCachedTurismoJourneySteps(
  client: QueryClient,
  journeyId: string,
  viewerId: string | null | undefined,
  steps: TurismoJourneyStep[],
) {
  client.setQueryData<TurismoJourneyDetailData | null>(
    turismoJourneyDetailKey(journeyId, viewerId),
    (current) => current ? { ...current, steps } : current,
  );
}
