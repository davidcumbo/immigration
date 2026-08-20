export type PinTrackingMode = 'GPS' | 'WEBXR' | 'ARCORE' | 'ARKIT';
export type PinVisibility = 'all' | 'community' | 'private';
export type PinCategory =
  | 'information' | 'tip' | 'alert' | 'job' | 'housing'
  | 'immigration' | 'event' | 'safety' | 'recommendation' | 'services' | 'other';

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
  category: PinCategory;
  visibility: PinVisibility;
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

// Stable, language-independent codes, same pattern as reportReasons.ts.
//
// `tone` is a Tailwind colour pair used ONLY on the AR overlay and the pin
// category chips. Category colour is functional here — over a live camera feed
// it is the only way to tell an alert from a tip at a glance, and the cards sit
// on unpredictable real-world backgrounds rather than the app's own surfaces.
// Everything else in Pins still uses the platform's accent/surface tokens.
export interface PinCategoryDef {
  code: PinCategory;
  translationKey: string;
  /** Solid background for the AR bubble + chip. */
  bg: string;
  /** Readable foreground on top of `bg`. */
  fg: string;
}

export const PIN_CATEGORIES: PinCategoryDef[] = [
  { code: 'information',    translationKey: 'pinCategoryInformation',    bg: 'bg-[#7c5cd6]', fg: 'text-white' },
  { code: 'tip',            translationKey: 'pinCategoryTip',            bg: 'bg-[#2f8f6b]', fg: 'text-white' },
  { code: 'alert',          translationKey: 'pinCategoryAlert',          bg: 'bg-[#b4642a]', fg: 'text-white' },
  { code: 'job',            translationKey: 'pinCategoryJob',            bg: 'bg-[#4a6fa5]', fg: 'text-white' },
  { code: 'housing',        translationKey: 'pinCategoryHousing',        bg: 'bg-[#3f7d7a]', fg: 'text-white' },
  { code: 'immigration',    translationKey: 'pinCategoryImmigration',    bg: 'bg-[#5b6bb5]', fg: 'text-white' },
  { code: 'event',          translationKey: 'pinCategoryEvent',          bg: 'bg-[#8a5a9e]', fg: 'text-white' },
  { code: 'safety',         translationKey: 'pinCategorySafety',         bg: 'bg-[#a05252]', fg: 'text-white' },
  { code: 'recommendation', translationKey: 'pinCategoryRecommendation', bg: 'bg-[#c06a8e]', fg: 'text-white' },
  { code: 'services',       translationKey: 'pinCategoryServices',       bg: 'bg-[#3d7fa8]', fg: 'text-white' },
  { code: 'other',          translationKey: 'pinCategoryOther',          bg: 'bg-[#5a5a64]', fg: 'text-white' },
];

const CATEGORY_BY_CODE = new Map(PIN_CATEGORIES.map((c) => [c.code, c]));

export function pinCategoryDef(category: PinCategory): PinCategoryDef {
  return CATEGORY_BY_CODE.get(category) ?? PIN_CATEGORIES[PIN_CATEGORIES.length - 1];
}

export const PIN_VISIBILITIES: { code: PinVisibility; translationKey: string }[] = [
  { code: 'all', translationKey: 'pinVisibilityAll' },
  { code: 'community', translationKey: 'pinVisibilityCommunity' },
  { code: 'private', translationKey: 'pinVisibilityPrivate' },
];

export function pinCategoryLabel(category: PinCategory, t: (key: string) => string): string {
  const found = PIN_CATEGORIES.find((c) => c.code === category);
  return found ? t(found.translationKey) : category;
}

export function pinVisibilityLabel(visibility: PinVisibility, t: (key: string) => string): string {
  const found = PIN_VISIBILITIES.find((v) => v.code === visibility);
  return found ? t(found.translationKey) : visibility;
}

// --- 3D map marker colour ------------------------------------------------
//
// The 3D map (PinMapView/MapEngine) uses a 5-colour marker scheme keyed on
// what KIND of note a pin is, not its topic — a different axis than
// PIN_CATEGORIES above. There is no such column, and this file's job is not
// to add one (the DB/API are frozen for this pass), so the token is derived
// from fields that already exist:
//   - like_count above a threshold reads as "featured" (gold) — a proxy for
//     community-vetted content, computed client-side, nothing stored.
//   - category 'event' reads as an event note (orange) — a direct match.
//   - visibility 'community' reads as a community note (green).
//   - everything else is a normal note (blue).
// 'story' (purple) has no data source yet — Stories don't write geo_pins —
// so the token exists for forward compatibility (the brief calls it out as
// "future") but nothing currently resolves to it.
export type PinMarkerTone = 'blue' | 'green' | 'orange' | 'purple' | 'gold';

export const PIN_MARKER_COLORS: Record<PinMarkerTone, string> = {
  blue: '#1d9bf0',   // Normal note — platform accent
  green: '#68bdf5',  // Community — light accent variant
  orange: '#1a8cd8', // Event — hover blue
  purple: '#8b9baa', // Story — slate
  gold: '#d7dadc',   // Featured — crisp light slate
};

const FEATURED_LIKE_THRESHOLD = 10;

export function pinMarkerTone(pin: Pick<NearbyGeoPin, 'category' | 'visibility' | 'like_count'>): PinMarkerTone {
  if (pin.like_count >= FEATURED_LIKE_THRESHOLD) return 'gold';
  if (pin.category === 'event') return 'orange';
  if (pin.visibility === 'community') return 'green';
  return 'blue';
}

export function pinMarkerColor(pin: Pick<NearbyGeoPin, 'category' | 'visibility' | 'like_count'>): string {
  return PIN_MARKER_COLORS[pinMarkerTone(pin)];
}
