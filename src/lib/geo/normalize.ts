/**
 * Shared geo-text normalizer for country/city matching.
 * Kept free of browser / platform imports so Worker matching can share it.
 * Must stay identical to normalizeGeoText in scripts/generate-geo-reference.mjs.
 */
export function normalizeGeoText(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
