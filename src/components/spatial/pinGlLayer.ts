import type { Map as MapLibreMap, MapGeoJSONFeature } from 'maplibre-gl';
// Named import, not the bare `GeoJSON.*` global: see the same note in
// MapEngine.tsx — this project's tsconfig `types` restriction turns off
// automatic ambient inclusion of @types/geojson's global namespace.
import type { Feature } from 'geojson';
import { pinMarkerTone, PIN_MARKER_COLORS, type NearbyGeoPin } from '../../types/geoPin';

// GPU-native clustered pin layer for MapEngine/PinMapView. Each pin is a
// teardrop icon (CORE_LAYER, a `symbol` layer) with a soft `circle` glow
// underneath it (HALO_LAYER) for hover/click feedback — circle-radius and
// circle-opacity are PAINT properties, which is what lets MapLibre ease them
// smoothly on its own via `<prop>-transition` off a feature-state flip, no
// per-frame JS. (icon-size is a layout property with no such transition,
// which is why the "pop" lives in the halo rather than the icon itself.)
//
// Pins remain individual at globe zooms, matching physical map pins pushed
// into a model Earth. MapLibre's symbol collision still keeps labels tidy,
// while icon overlap is intentional here: each location remains recognisable.

const SOURCE_ID = 'himmih-geo-pins';
const CLUSTER_LAYER = 'himmih-pin-clusters';
const CLUSTER_COUNT_LAYER = 'himmih-pin-cluster-count';
const HALO_LAYER = 'himmih-pin-halo';
const CORE_LAYER = 'himmih-pin-core';

const CLICK_POP_MS = 260;
// How close the camera pulls in when a pin is tapped — close enough to read
// the note's surroundings, capped so tapping a pin never zooms OUT.
const PIN_REVEAL_ZOOM = 5;

// The classic teardrop marker, tinted per pin at render time instead of five
// separate images — one SDF icon registered once, coloured via `icon-color`
// the same way the circle layers below were coloured via `circle-color`.
// It's Lucide's own MapPin glyph (the icon already used elsewhere in Pins as
// the category fallback) rasterized as a solid silhouette: filled outline
// with the inner ring punched out, so it reads as "pin with a window" rather
// than a plain teardrop.
const PIN_ICON_ID = 'himmih-pin-marker';
const PIN_ICON_PX = 96;
const PIN_ICON_VIEWBOX = 24;
const PIN_ICON_OUTER_PATH =
  'M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0';
const PIN_ICON_HOLE = { cx: 12, cy: 10, r: 3 };

function buildPinIcon(): { width: number; height: number; data: Uint8ClampedArray } {
  const canvas = document.createElement('canvas');
  canvas.width = PIN_ICON_PX;
  canvas.height = PIN_ICON_PX;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(PIN_ICON_PX / PIN_ICON_VIEWBOX, PIN_ICON_PX / PIN_ICON_VIEWBOX);
  ctx.fillStyle = '#fff';
  ctx.fill(new Path2D(PIN_ICON_OUTER_PATH));
  // Punch the inner ring out of the silhouette rather than drawing it on top —
  // an SDF image is read from its alpha channel, so a circle merely painted
  // over the fill would still read as solid.
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(PIN_ICON_HOLE.cx, PIN_ICON_HOLE.cy, PIN_ICON_HOLE.r, 0, Math.PI * 2);
  ctx.fill();
  const { data } = ctx.getImageData(0, 0, PIN_ICON_PX, PIN_ICON_PX);
  return { width: PIN_ICON_PX, height: PIN_ICON_PX, data };
}

export interface PinGlLayerHandle {
  setPins: (pins: NearbyGeoPin[]) => void;
  destroy: () => void;
}

export function attachPinLayer(
  map: MapLibreMap,
  onSelect: (pinId: string) => void
): PinGlLayerHandle {
  let hoveredId: string | number | null = null;

  const toneColorExpr: any = ['match', ['get', 'tone'],
    'green', PIN_MARKER_COLORS.green,
    'orange', PIN_MARKER_COLORS.orange,
    'purple', PIN_MARKER_COLORS.purple,
    'gold', PIN_MARKER_COLORS.gold,
    PIN_MARKER_COLORS.blue,
  ];

  if (!map.getSource(SOURCE_ID)) {
    map.addSource(SOURCE_ID, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
      cluster: false,
    });
  }

  if (!map.getLayer(CLUSTER_LAYER)) {
    map.addLayer({
      id: CLUSTER_LAYER,
      type: 'circle',
      source: SOURCE_ID,
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': PIN_MARKER_COLORS.blue,
        'circle-opacity': 0.85,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
        'circle-radius': ['step', ['get', 'point_count'], 16, 5, 20, 15, 26],
      },
    });
    map.addLayer({
      id: CLUSTER_COUNT_LAYER,
      type: 'symbol',
      source: SOURCE_ID,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-size': 12,
        'text-font': ['Noto Sans Bold'],
      },
      paint: { 'text-color': '#ffffff' },
    });
  }

  if (!map.getLayer(HALO_LAYER)) {
    map.addLayer({
      id: HALO_LAYER,
      type: 'circle',
      source: SOURCE_ID,
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': toneColorExpr,
        'circle-blur': 0.75,
        'circle-opacity': 0.55,
        // Feature-state-driven + declared *-transition below = MapLibre
        // eases this on its own whenever hover/active flips, no RAF loop.
        'circle-radius': [
          'case',
          ['boolean', ['feature-state', 'active'], false], 26,
          ['boolean', ['feature-state', 'hover'], false], 20,
          14,
        ],
        'circle-radius-transition': { duration: 220 },
        'circle-opacity-transition': { duration: 220 },
      },
    });
  }

  if (!map.hasImage(PIN_ICON_ID)) {
    map.addImage(PIN_ICON_ID, buildPinIcon(), { sdf: true, pixelRatio: 2 });
  }

  if (!map.getLayer(CORE_LAYER)) {
    map.addLayer({
      id: CORE_LAYER,
      type: 'symbol',
      source: SOURCE_ID,
      filter: ['!', ['has', 'point_count']],
      layout: {
        'icon-image': PIN_ICON_ID,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 0, 0.42, 3, 0.52, 10, 0.6, 17, 0.72],
        'icon-anchor': 'bottom',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
      paint: {
        'icon-color': toneColorExpr,
        'icon-halo-color': '#ffffff',
        'icon-halo-width': 1,
      },
    });
  }

  const setHover = (id: string | number | null, hover: boolean) => {
    if (id == null) return;
    map.setFeatureState({ source: SOURCE_ID, id }, { hover });
  };

  const onMouseMove = (e: any) => {
    const feature = e.features?.[0] as MapGeoJSONFeature | undefined;
    map.getCanvas().style.cursor = feature ? 'pointer' : '';
    if (feature?.id === hoveredId) return;
    setHover(hoveredId, false);
    hoveredId = feature?.id ?? null;
    setHover(hoveredId, true);
  };
  const onMouseLeave = () => {
    map.getCanvas().style.cursor = '';
    setHover(hoveredId, false);
    hoveredId = null;
  };

  const onClusterClick = (e: any) => {
    const feature = e.features?.[0];
    const clusterId = feature?.properties?.cluster_id;
    const source: any = map.getSource(SOURCE_ID);
    if (clusterId == null || !source) return;
    source.getClusterExpansionZoom(clusterId, (err: any, zoom: number) => {
      if (err) return;
      map.easeTo({ center: feature.geometry.coordinates, zoom, duration: 500, essential: true });
    });
  };

  const onPinClick = (e: any) => {
    const feature = e.features?.[0] as MapGeoJSONFeature | undefined;
    const id = feature?.properties?.pinId as string | undefined;
    if (!id || feature?.id == null) return;

    // Click "pop": bump the feature-state, let the declared transitions ease
    // it, then release — a deliberate, tactile confirmation the tap landed.
    map.setFeatureState({ source: SOURCE_ID, id: feature.id }, { active: true });
    window.setTimeout(() => {
      map.setFeatureState({ source: SOURCE_ID, id: feature.id! }, { active: false });
    }, CLICK_POP_MS);

    // Pull the camera onto the pin before/while its note opens — only ever
    // zooms IN (Math.max), so tapping a pin you're already close to doesn't
    // pull the view back out.
    const coords = (feature!.geometry as any).coordinates as [number, number];
    if (map.getZoom() < PIN_REVEAL_ZOOM - 0.2) {
      // First click only reveals the area and separates nearby markers.
      map.flyTo({ center: coords, zoom: PIN_REVEAL_ZOOM, pitch: 0, duration: 1200, essential: true });
      return;
    }

    // A second click opens the note without changing or replacing the globe.
    onSelect(id);
  };

  map.on('mousemove', CORE_LAYER, onMouseMove);
  map.on('mouseleave', CORE_LAYER, onMouseLeave);
  map.on('click', CORE_LAYER, onPinClick);
  map.on('click', CLUSTER_LAYER, onClusterClick);
  map.on('mouseenter', CLUSTER_LAYER, () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', CLUSTER_LAYER, () => { map.getCanvas().style.cursor = ''; });

  return {
    setPins(pins: NearbyGeoPin[]) {
      const features: Feature[] = pins.map((pin) => ({
        type: 'Feature',
        id: hashPinId(pin.id),
        properties: { pinId: pin.id, tone: pinMarkerTone(pin) },
        geometry: { type: 'Point', coordinates: [pin.longitude, pin.latitude] },
      }));
      const source: any = map.getSource(SOURCE_ID);
      source?.setData({ type: 'FeatureCollection', features });
    },
    destroy() {
      map.off('mousemove', CORE_LAYER, onMouseMove);
      map.off('mouseleave', CORE_LAYER, onMouseLeave);
      map.off('click', CORE_LAYER, onPinClick);
      map.off('click', CLUSTER_LAYER, onClusterClick);
      for (const id of [CLUSTER_COUNT_LAYER, CLUSTER_LAYER, CORE_LAYER, HALO_LAYER]) {
        if (map.getLayer(id)) map.removeLayer(id);
      }
      if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
    },
  };
}

/** MapLibre feature-state ids must be numbers — hash the UUID deterministically. */
function hashPinId(uuid: string): number {
  let hash = 0;
  for (let i = 0; i < uuid.length; i++) {
    hash = (hash * 31 + uuid.charCodeAt(i)) | 0;
  }
  return hash >>> 0;
}
