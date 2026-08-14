import type { Map as MapLibreMap, MapGeoJSONFeature } from 'maplibre-gl';
// Named import, not the bare `GeoJSON.*` global: see the same note in
// MapEngine.tsx — this project's tsconfig `types` restriction turns off
// automatic ambient inclusion of @types/geojson's global namespace.
import type { Feature } from 'geojson';
import { pinMarkerTone, PIN_MARKER_COLORS, type NearbyGeoPin } from '../../types/geoPin';

// GPU-native clustered pin layer for MapEngine/PinMapView. Deliberately built
// from `circle` layers rather than custom icon sprites: circle-radius,
// circle-opacity and circle-blur are all PAINT properties, and paint
// properties are the ones MapLibre can animate smoothly on their own via
// `<prop>-transition` — so hover/click "pop" needs no per-frame JS, only a
// feature-state flip. (icon-size, by contrast, is a layout property with no
// native transition, which is why this isn't a symbol/sprite layer.)
//
// Source is `cluster: true`, so pins that overlap at the current zoom collapse
// into a count bubble automatically — the "cluster when zoomed out" and
// "hardware-accelerated, lightweight" requirements come from MapLibre's own
// GPU-side clustering, not custom code.

const SOURCE_ID = 'himmih-geo-pins';
const CLUSTER_LAYER = 'himmih-pin-clusters';
const CLUSTER_COUNT_LAYER = 'himmih-pin-cluster-count';
const HALO_LAYER = 'himmih-pin-halo';
const CORE_LAYER = 'himmih-pin-core';

const CLICK_POP_MS = 260;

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
      cluster: true,
      clusterRadius: 50,
      clusterMaxZoom: 16,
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

  if (!map.getLayer(CORE_LAYER)) {
    map.addLayer({
      id: CORE_LAYER,
      type: 'circle',
      source: SOURCE_ID,
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': toneColorExpr,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
        'circle-radius': [
          'case',
          ['boolean', ['feature-state', 'active'], false], 10,
          ['boolean', ['feature-state', 'hover'], false], 8.5,
          7,
        ],
        'circle-radius-transition': { duration: 220 },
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
