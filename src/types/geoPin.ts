export type PinTrackingMode = 'GPS' | 'WEBXR' | 'ARCORE' | 'ARKIT';

export interface GeoPin {
  id: string;
  user_id: string;
  latitude: number;
  longitude: number;
  altitude: number | null;
  accuracy: number | null;
  heading: number | null;
  pitch: number | null;
  roll: number | null;
  tracking_mode: PinTrackingMode;
  anchor_id: string | null;
  title: string;
  message: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string | null;
}

export interface NearbyGeoPin extends GeoPin {
  distance_meters: number;
  like_count: number;
  dislike_count: number;
  user_reaction: 'like' | 'dislike' | null;
  author_name: string | null;
  author_username: string | null;
  author_avatar_url: string | null;
}

// --- 3D map marker colour ------------------------------------------------
// Featured (high likes) vs normal note. No category/visibility axes anymore.
export type PinMarkerTone = 'blue' | 'gold';

export const PIN_MARKER_COLORS: Record<PinMarkerTone, string> = {
  blue: '#1d9bf0',
  gold: '#d7dadc',
};

const FEATURED_LIKE_THRESHOLD = 10;

export function pinMarkerTone(pin: Pick<NearbyGeoPin, 'like_count'>): PinMarkerTone {
  if (pin.like_count >= FEATURED_LIKE_THRESHOLD) return 'gold';
  return 'blue';
}

export function pinMarkerColor(pin: Pick<NearbyGeoPin, 'like_count'>): string {
  return PIN_MARKER_COLORS[pinMarkerTone(pin)];
}
