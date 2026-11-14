import type { FeatureCollection, Point } from 'geojson';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { TRANSPORT_HUBS } from '../../data/transportHubs';

const SOURCE_ID = 'himmih-transport-hubs';
const LAYER_ID = 'himmih-transport-hubs-layer';
const LABEL_ID = 'himmih-transport-hubs-label';

export interface TransportHubsLayerHandle {
  destroy: () => void;
}

/** Static special pins for airports / stations / bus terminals. */
export function attachTransportHubsLayer(map: MapLibreMap): TransportHubsLayerHandle {
  const collection: FeatureCollection<Point> = {
    type: 'FeatureCollection',
    features: TRANSPORT_HUBS.map((hub) => ({
      type: 'Feature',
      properties: { id: hub.id, name: hub.name, kind: hub.kind },
      geometry: { type: 'Point', coordinates: [hub.longitude, hub.latitude] },
    })),
  };

  if (!map.getSource(SOURCE_ID)) {
    map.addSource(SOURCE_ID, { type: 'geojson', data: collection });
  }

  if (!map.getLayer(LAYER_ID)) {
    map.addLayer({
      id: LAYER_ID,
      type: 'circle',
      source: SOURCE_ID,
      paint: {
        'circle-radius': 7,
        'circle-color': [
          'match',
          ['get', 'kind'],
          'airport', '#1d9bf0',
          'train', '#d7dadc',
          'bus', '#818384',
          '#1d9bf0',
        ],
        'circle-stroke-width': 2,
        'circle-stroke-color': '#000000',
      },
    });
  }

  if (!map.getLayer(LABEL_ID)) {
    map.addLayer({
      id: LABEL_ID,
      type: 'symbol',
      source: SOURCE_ID,
      layout: {
        'text-field': ['get', 'name'],
        'text-size': 11,
        'text-offset': [0, 1.2],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': '#ffffff',
        'text-halo-color': '#000000',
        'text-halo-width': 1.2,
      },
      minzoom: 8,
    });
  }

  return {
    destroy() {
      if (map.getLayer(LABEL_ID)) map.removeLayer(LABEL_ID);
      if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
      if (map.getSource(SOURCE_ID)) map.removeSource(SOURCE_ID);
    },
  };
}
