import { supabase } from './supabase';
import type { GeoPin, NearbyGeoPin, PinCategory, PinTrackingMode, PinVisibility } from '../types/geoPin';
import type { Pose } from '../spatial-engine/types';

// --- HIMMIH Pins client -------------------------------------------------------------------
// Same pattern as creditsClient.ts: reads/writes go straight to Supabase, RLS enforces who
// can see/edit/delete what (see supabase/migrations/20260807100000_geo_pins.sql). The one
// RPC (get_nearby_geo_pins) exists only because the radius search needs PostGIS math.

async function requireUserId(message: string): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user?.id;
  if (!userId) throw new Error(message);
  return userId;
}

export interface CreatePinInput {
  title: string;
  message: string;
  category: PinCategory;
  visibility: PinVisibility;
}

/** Creates a pin at the observer's current pose — position/orientation are never chosen manually. */
export async function createPin(pose: Pose, trackingMode: PinTrackingMode, input: CreatePinInput): Promise<GeoPin> {
  const userId = await requireUserId('Precisas de iniciar sessão para criar um Pin.');

  const { data, error } = await supabase
    .from('geo_pins')
    .insert({
      user_id: userId,
      latitude: pose.latitude,
      longitude: pose.longitude,
      altitude: pose.altitude,
      accuracy: pose.accuracy,
      heading: pose.heading,
      pitch: pose.pitch,
      roll: pose.roll,
      tracking_mode: trackingMode,
      title: input.title.trim(),
      message: input.message.trim() || null,
      category: input.category,
      visibility: input.visibility,
    })
    .select('*')
    .single();

  if (error) throw new Error(error.message);
  return data as GeoPin;
}

/** get_nearby_geo_pins clamps `p_radius_meters` to this regardless of what's passed. */
export const MAP_PIN_RADIUS_METERS = 500;

/**
 * Pins near the given position, nearest first. Defaults to 50m — right for
 * the AR camera/radar views, where a pin is only meant to render once you're
 * standing where it was left. Map views pass MAP_PIN_RADIUS_METERS instead:
 * you pan and zoom to explore there rather than stand on top of each pin,
 * and 50m routinely showed nothing even where pins existed.
 */
export async function getNearbyPins(latitude: number, longitude: number, radiusMeters = 50): Promise<NearbyGeoPin[]> {
  const { data, error } = await supabase.rpc('get_nearby_geo_pins', {
    p_latitude: latitude,
    p_longitude: longitude,
    p_radius_meters: radiusMeters,
  });

  if (error) throw new Error(error.message);
  return (data as NearbyGeoPin[]) ?? [];
}

/**
 * A bounded world overview for the globe. Unlike the proximity RPC used by
 * AR, this intentionally spans every longitude so markers are already visible
 * before location permission resolves. RLS still removes pins the viewer may
 * not see and the cap prevents an unbounded globe payload.
 */
export async function getWorldPins(): Promise<NearbyGeoPin[]> {
  const { data, error } = await supabase
    .from('geo_pins')
    .select('id,user_id,latitude,longitude,altitude,accuracy,heading,pitch,roll,tracking_mode,anchor_id,title,message,category,visibility,created_at,updated_at,expires_at')
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .order('created_at', { ascending: false })
    .limit(1000);

  if (error) throw new Error(error.message);
  return (data ?? []).map((pin) => ({
    ...pin,
    distance_meters: 0,
    like_count: 0,
    dislike_count: 0,
    user_reaction: null,
    author_name: null,
    author_username: null,
    author_avatar_url: null,
  })) as NearbyGeoPin[];
}

export interface UpdatePinInput {
  title: string;
  message: string;
  category: PinCategory;
  visibility: PinVisibility;
}

/** Editing only ever touches title/message/category/visibility — never the captured geo/orientation fields. */
export async function updatePin(pinId: string, input: UpdatePinInput): Promise<void> {
  const { error } = await supabase
    .from('geo_pins')
    .update({
      title: input.title.trim(),
      message: input.message.trim() || null,
      category: input.category,
      visibility: input.visibility,
    })
    .eq('id', pinId);

  if (error) throw new Error(error.message);
}

/** Author or admin only — enforced by RLS, this just surfaces the resulting error. */
export async function deletePin(pinId: string): Promise<void> {
  const { error } = await supabase.from('geo_pins').delete().eq('id', pinId);
  if (error) throw new Error(error.message);
}

/** Sets/toggles the caller's own reaction. Passing null clears it. */
export async function setReaction(pinId: string, reaction: 'like' | 'dislike' | null): Promise<void> {
  const userId = await requireUserId('Precisas de iniciar sessão.');

  if (reaction === null) {
    const { error } = await supabase
      .from('geo_pin_reactions')
      .delete()
      .eq('pin_id', pinId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    return;
  }

  const { error } = await supabase
    .from('geo_pin_reactions')
    .upsert({ pin_id: pinId, user_id: userId, reaction }, { onConflict: 'pin_id,user_id' });
  if (error) throw new Error(error.message);
}

export async function reportPin(pinId: string, reportedUserId: string, reason: string): Promise<void> {
  const userId = await requireUserId('Precisas de iniciar sessão.');
  const { error } = await supabase
    .from('reports')
    .insert({ pin_id: pinId, reporter_id: userId, reported_user_id: reportedUserId, reason });
  if (error) throw new Error(error.message);
}

// --- Caching helper ----------------------------------------------------------------------
// Snaps a position to a ~25m grid so React Query only refetches nearby pins once the user
// has actually moved a meaningful distance, per the "não atualizar a cada frame" requirement.
const CACHE_GRID_METERS = 25;
const METERS_PER_DEGREE_LAT = 111320;

// `radiusMeters` is part of the key, not just an argument to the fetcher — the
// AR views and the map views now query the same position with different
// radii, and without this they'd collide on one cache entry and whichever
// mounted first would silently hand its result to the other.
export function nearbyPinsQueryKey(latitude: number, longitude: number, radiusMeters = 50): readonly [string, number, number, number] {
  const latStep = CACHE_GRID_METERS / METERS_PER_DEGREE_LAT;
  const lngScale = Math.max(Math.cos((latitude * Math.PI) / 180), 0.01);
  const lngStep = CACHE_GRID_METERS / (METERS_PER_DEGREE_LAT * lngScale);
  const snappedLat = Number((Math.round(latitude / latStep) * latStep).toFixed(6));
  const snappedLng = Number((Math.round(longitude / lngStep) * lngStep).toFixed(6));
  return ['geo-pins-nearby', snappedLat, snappedLng, radiusMeters] as const;
}
