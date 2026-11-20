/** Day/night + AIAAN view plates for the Business landing — viewer's local clock. */

export type LandingSky = 'day' | 'night';

export type LandingAirportView = 'exterior' | 'aerial' | 'airside';

/** Local civil day: 06:00 inclusive → 18:00 exclusive. */
export function landingSkyForLocalHour(hour: number): LandingSky {
  const h = ((hour % 24) + 24) % 24;
  return h >= 6 && h < 18 ? 'day' : 'night';
}

export function landingSkyNow(now = new Date()): LandingSky {
  return landingSkyForLocalHour(now.getHours());
}

/** Milliseconds until the next 06:00 or 18:00 local boundary. */
export function msUntilNextLandingSkyChange(now = new Date()): number {
  const next = new Date(now);
  next.setSeconds(0, 0);
  next.setMinutes(0);
  const hour = now.getHours();
  if (hour >= 6 && hour < 18) {
    next.setHours(18, 0, 0, 0);
  } else if (hour < 6) {
    next.setHours(6, 0, 0, 0);
  } else {
    next.setDate(next.getDate() + 1);
    next.setHours(6, 0, 0, 0);
  }
  return Math.max(1_000, next.getTime() - now.getTime());
}

/**
 * Compressed authentic AIAAN (NBJ) WebP plates — see `public/landing-aiaan/SOURCES.md`.
 * Typically 35–95 KB each; night plates are graded from the same authentic day stills.
 */
export const LANDING_AIAAN_VIEWS: Record<LandingAirportView, Record<LandingSky, string>> = {
  exterior: {
    day: '/landing-aiaan/exterior-day.webp',
    night: '/landing-aiaan/exterior-night.webp',
  },
  aerial: {
    day: '/landing-aiaan/aerial-day.webp',
    night: '/landing-aiaan/aerial-night.webp',
  },
  airside: {
    day: '/landing-aiaan/airside-day.webp',
    night: '/landing-aiaan/airside-night.webp',
  },
};

export const LANDING_AIRPORT_DAY = LANDING_AIAAN_VIEWS.exterior.day;
export const LANDING_AIRPORT_NIGHT = LANDING_AIAAN_VIEWS.exterior.night;
