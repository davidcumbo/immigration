import { supabase } from './supabase';

// --- Turismo stories, as map data ------------------------------------------------------
// Same shape as geoPinsClient.ts: reads go straight to Supabase, and the one RPC exists
// only because a radius search needs PostGIS (see
// supabase/migrations/20260809120000_turismo_posts_geolocation.sql).
//
// A story's position is optional by design — the grid on /turismo is the primary surface
// and must keep working when geolocation is refused. Only stories that carry coordinates
// are ever returned here, so the map simply shows fewer stories than the grid.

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

/** Hard cap so a stuck GPS / permission prompt can never block story upload. */
export const STORY_POSITION_DEADLINE_MS = 2500;

/**
 * One-shot position read for tagging a story at publish time.
 *
 * Never rejects and never opens the permission dialog: by the time the background
 * publisher runs, the composer is already closed, so `askBeforeDevice('geolocation')`
 * would hang the job forever while the tray spins (owner 2026-11-30). Only a
 * previously granted permission (or a cached fix) pins the story; otherwise it
 * posts without a map pin.
 */
export async function captureStoryPosition(): Promise<{ latitude: number; longitude: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return null;

  try {
    const status = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    if (status && status.state !== 'granted') return null;
  } catch {
    // permissions.query is missing or geolocation is not a PermissionName — try a silent read.
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: { latitude: number; longitude: number } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), STORY_POSITION_DEADLINE_MS);
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => finish({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }),
        () => finish(null),
        { enableHighAccuracy: false, timeout: STORY_POSITION_DEADLINE_MS, maximumAge: 300_000 },
      );
    } catch {
      finish(null);
    }
  });
}
