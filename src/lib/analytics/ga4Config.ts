/**
 * Central Google Analytics 4 configuration.
 *
 * The measurement ID lives here so every surface (HIMMIH, Ads, Business, the native app)
 * reads the same value. Override it at build time with VITE_GA4_MEASUREMENT_ID when the
 * live GA4 stream is known; until then the documented placeholder stays in source.
 *
 * The ID is public (it ships in the browser). It is not a secret.
 */

/** Placeholder supplied for this integration. Replace with the live G- stream ID. */
export const GA4_MEASUREMENT_ID = 'G-XXXXXXXXXX';

/** GA4 measurement IDs are `G-` followed by letters and digits. */
const MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]+$/;

/**
 * The ID this build should send hits to. The Vite env wins when it is a well-formed ID,
 * so production can point at the real stream without editing this file.
 */
export function ga4MeasurementId(): string {
  const fromEnv = typeof import.meta !== 'undefined'
    ? String((import.meta as ImportMeta & { env?: Record<string, unknown> }).env?.VITE_GA4_MEASUREMENT_ID ?? '').trim()
    : '';
  if (MEASUREMENT_ID_PATTERN.test(fromEnv)) return fromEnv;
  return GA4_MEASUREMENT_ID;
}

/** True when `id` can be handed to gtag.js. */
export function isGa4MeasurementId(id: string): boolean {
  return MEASUREMENT_ID_PATTERN.test(id);
}
