/**
 * Destinos globe map style helpers — keep the satellite view clean so country
 * flags and the blue outline stay readable (no tourist/POI pin clutter).
 */

/** Layer ids that dirty the hybrid satellite with teardrop POI markers. */
export function isDeclutterGlobeLayerId(layerId: string): boolean {
  const id = layerId.toLowerCase();
  if (id.includes('poi')) return true;
  if (id.includes('airport') && !id.includes('label')) return true;
  if (id.includes('transit') || id.includes('bus') || id.includes('rail') || id.includes('ferry')) return true;
  if (id.includes('parking') || id.includes('attraction') || id.includes('tourism')) return true;
  if (id.includes('housenumber') || id.includes('house-number')) return true;
  if (id.includes('oneway') || id.includes('highway-name') || id.includes('road_label')) return true;
  // Generic marker/pin symbol layers (not country place labels).
  if ((id.includes('marker') || id.includes('pin')) && !id.includes('place')) return true;
  return false;
}

export type GlobeStyleLayer = { id: string; type?: string };

/** Ids to hide on the Destinos globe style. */
export function declutterGlobeLayerIds(layers: readonly GlobeStyleLayer[]): string[] {
  return layers.filter((layer) => isDeclutterGlobeLayerId(layer.id)).map((layer) => layer.id);
}
