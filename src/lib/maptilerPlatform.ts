/**
 * Platform MapTiler styles — one place for interactive maps and static stills.
 * Interactive hybrid keeps place labels but never POI teardrops; static stills
 * use pure satellite so white POI pins cannot appear anywhere on the platform.
 */

/** Interactive Destinos globe — satellite + place labels (POIs stripped at load). */
export const MAPTILER_INTERACTIVE_STYLE = 'hybrid';

/** Static covers / heroes — pure satellite, no POI icons baked into the image. */
export const MAPTILER_STATIC_STYLE = 'satellite';

export function maptilerStyleUrl(style: string, key: string): string {
  return `https://api.maptiler.com/maps/${style}/style.json?key=${encodeURIComponent(key)}`;
}

export function maptilerStaticStillUrl(opts: {
  style: string;
  lon: number;
  lat: number;
  zoom: number;
  width: number;
  height: number;
  key: string;
}): string {
  const center = `${opts.lon.toFixed(6)},${opts.lat.toFixed(6)},${opts.zoom}`;
  const size = `${opts.width}x${opts.height}@2x`;
  return `https://api.maptiler.com/maps/${opts.style}/static/${center}/${size}.webp?key=${encodeURIComponent(opts.key)}`;
}

/**
 * Layer ids that draw white POI / amenity / transit pins on MapTiler hybrid.
 * Place / country / water labels stay — they orient without dirtying the view.
 */
export function isPlatformPoiLayerId(layerId: string): boolean {
  const id = layerId.toLowerCase();
  if (id.includes('poi') || id.includes('amenity') || id.includes('attraction')) return true;
  if (id.includes('tourism') || id.includes('viewpoint') || id.includes('picnic')) return true;
  if (id.includes('airport') && !id.includes('label')) return true;
  if (id.includes('transit') || id.includes('bus') || id.includes('rail') || id.includes('ferry')) return true;
  if (id.includes('subway') || id.includes('tram') || id.includes('station') && id.includes('icon')) return true;
  if (id.includes('parking') || id.includes('fuel') || id.includes('charging')) return true;
  if (id.includes('housenumber') || id.includes('house-number') || id.includes('address')) return true;
  if (id.includes('oneway') || id.includes('highway-name') || id.includes('road_label')) return true;
  if (id.includes('hospital') || id.includes('school') || id.includes('college') || id.includes('university')) return true;
  if (id.includes('religion') || id.includes('worship') || id.includes('cemetery')) return true;
  if (id.includes('shop') || id.includes('restaurant') || id.includes('cafe') || id.includes('bar')) return true;
  if (id.includes('hotel') || id.includes('hostel') || id.includes('lodging')) return true;
  if (id.includes('sport') || id.includes('stadium') || id.includes('playground') || id.includes('golf')) return true;
  if (id.includes('museum') || id.includes('cinema') || id.includes('theatre') || id.includes('theater')) return true;
  if (id.includes('toilet') || id.includes('drinking') || id.includes('waste') || id.includes('recycling')) return true;
  if ((id.includes('marker') || id.includes('pin')) && !id.includes('place')) return true;
  return false;
}

export type PlatformMapLayer = { id: string; type?: string };

/** Ids to hide on every interactive MapTiler map on the platform. */
export function platformPoiLayerIds(layers: readonly PlatformMapLayer[]): string[] {
  return layers.filter((layer) => isPlatformPoiLayerId(layer.id)).map((layer) => layer.id);
}
