/**
 * External map page for a Visitas place. Prefer recorded coordinates when the
 * feed carries them; otherwise search by place + country name.
 */

function finiteCoord(value: unknown, min: number, max: number): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

export function placeMapHref(input: {
  placeName: string;
  countryName?: string | null;
  lat?: number | null;
  lon?: number | null;
}): string | null {
  const lat = finiteCoord(input.lat, -90, 90);
  const lon = finiteCoord(input.lon, -180, 180);
  if (lat != null && lon != null) {
    const query = `${lat.toFixed(6)},${lon.toFixed(6)}`;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  const place = typeof input.placeName === 'string' ? input.placeName.trim() : '';
  if (!place) return null;
  const country = typeof input.countryName === 'string' ? input.countryName.trim() : '';
  const query = country ? `${place}, ${country}` : place;
  if (query.length > 400) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
