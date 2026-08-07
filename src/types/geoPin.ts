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
