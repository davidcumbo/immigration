import { supabase } from './supabase';
import type { TurismoJourney } from '../types/turismo';

/**
 * The journeys grid (TurismoJourneyList), a page at a time (hooks/useDirectoryList.ts): newest
 * first, published journeys and the reader's own drafts (RLS decides which). It used to read
 * every journey on every visit.
 */
export const JOURNEY_COLUMNS = 'id, user_id, title, description, objective, media_url, status, created_at, updated_at, profiles:user_id(full_name, avatar_url)';

interface JourneyRow {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  objective: string | null;
  media_url: string | null;
  status: 'draft' | 'published';
  created_at: string | null;
  updated_at: string | null;
  profiles: { full_name: string | null; avatar_url: string | null } | null;
}

export function toJourney(row: JourneyRow): TurismoJourney {
  return {
    id: row.id,
    user_id: row.user_id,
    title: row.title,
    description: row.description ?? undefined,
    objective: row.objective ?? undefined,
    media_url: row.media_url ?? undefined,
    status: row.status,
    created_at: row.created_at ?? undefined,
    updated_at: row.updated_at ?? undefined,
    user_name: row.profiles?.full_name ?? undefined,
    user_avatar: row.profiles?.avatar_url ?? undefined,
  };
}

export async function fetchJourneysPage(range: { from: number; to: number }): Promise<TurismoJourney[]> {
  const { data, error } = await supabase
    .from('turismo_journeys')
    .select(JOURNEY_COLUMNS)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(range.from, range.to);
  if (error) throw error;
  return ((data ?? []) as unknown as JourneyRow[]).map(toJourney);
}

export async function fetchJourneysByIds(ids: string[]): Promise<TurismoJourney[]> {
  const { data, error } = await supabase.from('turismo_journeys').select(JOURNEY_COLUMNS).in('id', ids);
  if (error) throw error;
  return ((data ?? []) as unknown as JourneyRow[]).map(toJourney);
}

/** One journey, for a link straight to it (`?journey=`) — whatever page the grid is on. */
export async function fetchJourney(id: string): Promise<TurismoJourney | null> {
  const { data, error } = await supabase.from('turismo_journeys').select(JOURNEY_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? toJourney(data as unknown as JourneyRow) : null;
}
