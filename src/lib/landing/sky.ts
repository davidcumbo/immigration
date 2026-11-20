/** Day/night for the signed-out landing airport scene — viewer's local clock. */

export type LandingSky = 'day' | 'night';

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

/** N'djili International Airport (FIH / FZAA), Kinshasa — short highlight loop. */
export const LANDING_NDJILI_VIDEO = '/landing-ndjili/fih-highlights.webm';
export const LANDING_NDJILI_POSTER = '/landing-ndjili/fih-poster.webp';
export const LANDING_NDJILI_NIGHT_POSTER = '/landing-ndjili/fih-poster-night.webp';
export const LANDING_NDJILI_SOURCE = 'https://www.youtube.com/watch?v=zieIUWGWkMQ';
