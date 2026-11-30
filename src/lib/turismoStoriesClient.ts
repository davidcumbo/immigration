import { supabase } from './supabase';

// --- Turismo stories, as map data ------------------------------------------------------
// Same shape as geoPinsClient.ts: reads go straight to Supabase, and the one RPC exists
// only because a radius search needs PostGIS (see
// supabase/migrations/20260809120000_turismo_posts_geolocation.sql).
//
// A story's position is optional by design — the grid on /turismo is the primary surface.
// Publish never requests location (owner 2026-11-30); only stories that already carry
// coordinates from older rows (or another writer) appear on the map.

export interface NearbyTurismoStory {
  id: string;
  user_id: string;
  media_url: string;
  description: string | null;
  created_at: string;
  expires_at: string | null;
  latitude: number;
  longitude: number;
  reactions_count: number;
  views_count: number;
  distance_meters: number;
  author_name: string | null;
  author_avatar_url: string | null;
}

/** Radius wide enough to cover a city and its surroundings, not just the street. */
const STORY_RADIUS_METERS = 25000;

export function nearbyTurismoStoriesQueryKey(latitude: number, longitude: number) {
  // Rounded to ~1km so panning/jitter doesn't refetch on every pose update, matching the
  // spirit of nearbyPinsQueryKey but at this layer's much coarser scale.
  return ['turismo-stories-nearby', latitude.toFixed(2), longitude.toFixed(2)] as const;
}

export async function getNearbyTurismoStories(
  latitude: number,
  longitude: number
): Promise<NearbyTurismoStory[]> {
  const { data, error } = await supabase.rpc('get_nearby_turismo_stories', {
    p_latitude: latitude,
    p_longitude: longitude,
    p_radius_meters: STORY_RADIUS_METERS,
  });

  if (error) throw new Error(error.message);
  return (data as NearbyTurismoStory[]) ?? [];
}

/**
 * Publish never tags a story with the device location (owner 2026-11-30).
 * Kept as a no-op on the publish-queue deps so older outbox records / tests stay typed.
 */
export async function captureStoryPosition(): Promise<{ latitude: number; longitude: number } | null> {
  return null;
}
