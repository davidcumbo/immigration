import React, { useEffect, useRef } from 'react';
import {
  AttributionControl,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type FilterSpecification,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { chooseVisibleDestinosPins } from '../../lib/destinosGlobePins';
import {
  MAPTILER_INTERACTIVE_STYLE,
  maptilerStyleUrl,
  platformPoiLayerIds,
} from '../../lib/maptilerPlatform';
import { CAPITAL_COORDS, capitalCoords } from '../../lib/geo/capitalCoords.generated';
import { countryByCode, geoLanguage } from '../../lib/geo/countries';
import { COUNTRY_FACTS } from '../../lib/geo/countryFacts.generated';
import type { GeoLanguage } from '../../lib/geo/types';
import './destinosGlobe.css';

type GlobePin = {
  code: string;
  lngLat: [number, number];
  area: number;
  marker: Marker;
};

setWorkerUrl(maplibreWorkerUrl);

const COUNTRY_SOURCE = 'destinos-countries';
const COUNTRY_FILL = 'destinos-country-fill';
const COUNTRY_LINE = 'destinos-country-line';
/** Platform accent — the viewed country is delimited in this blue on the globe. */
const ACTIVE_COUNTRY_BLUE = '#1d9bf0';

const OSM_FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};

function maptilerKey(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const key = typeof env?.VITE_MAPTILER_KEY === 'string' ? env.VITE_MAPTILER_KEY.trim() : '';
  return key.length >= 8 ? key : '';
}

function styleUrl(): string | StyleSpecification {
  const key = maptilerKey();
  if (!key) return OSM_FALLBACK_STYLE;
  // Hybrid = high-quality satellite + place labels; POI layers are stripped below.
  return maptilerStyleUrl(MAPTILER_INTERACTIVE_STYLE, key);
}

function setupSky(map: MapLibreMap): void {
  map.setSky({
    'sky-color': '#0a1628',
    'horizon-color': '#1a3a5c',
    'fog-color': '#0d1f33',
    'horizon-fog-blend': 0.6,
    'sky-horizon-blend': 0.85,
    'atmosphere-blend': 0.65,
  });
}

/** Hide every platform POI / transit pin layer — never show white teardrops. */
function declutterHybridStyle(map: MapLibreMap): void {
  const style = map.getStyle();
  if (!style?.layers) return;
  for (const id of platformPoiLayerIds(style.layers)) {
    if (!map.getLayer(id)) continue;
    try {
      map.setLayoutProperty(id, 'visibility', 'none');
    } catch {
      /* layer may not support visibility */
    }
  }
}

function activeCountryFilter(iso: string): FilterSpecification {
  return [
    'all',
    ['==', ['get', 'level'], 0],
    ['any',
      ['==', ['get', 'iso_a2'], iso],
      ['==', ['downcase', ['to-string', ['get', 'iso_a2']]], iso.toLowerCase()],
    ],
  ];
}

/** Blue fill + outline for the country being viewed (MapTiler countries tiles). */
function syncActiveCountryOutline(map: MapLibreMap, code: string): void {
  const key = maptilerKey();
  if (!key || !map.isStyleLoaded()) return;
  const iso = code.toUpperCase();
  const filter = activeCountryFilter(iso);

  if (!map.getSource(COUNTRY_SOURCE)) {
    map.addSource(COUNTRY_SOURCE, {
      type: 'vector',
      url: `https://api.maptiler.com/tiles/countries/tiles.json?key=${encodeURIComponent(key)}`,
    });
    map.addLayer({
      id: COUNTRY_FILL,
      type: 'fill',
      source: COUNTRY_SOURCE,
      'source-layer': 'administrative',
      filter,
      paint: {
        'fill-color': ACTIVE_COUNTRY_BLUE,
        'fill-opacity': 0.22,
      },
    });
    map.addLayer({
      id: COUNTRY_LINE,
      type: 'line',
      source: COUNTRY_SOURCE,
      'source-layer': 'administrative',
      filter,
      paint: {
        'line-color': ACTIVE_COUNTRY_BLUE,
        'line-width': 2.75,
        'line-opacity': 0.98,
      },
    });
    return;
  }
  if (map.getLayer(COUNTRY_FILL)) map.setFilter(COUNTRY_FILL, filter);
  if (map.getLayer(COUNTRY_LINE)) map.setFilter(COUNTRY_LINE, filter);
}

function flagPinElement(code: string, name: string, active: boolean): HTMLElement {
  const root = document.createElement('button');
  root.type = 'button';
  root.className = `destinos-globe-pin${active ? ' destinos-globe-pin--active' : ''}`;
  root.dataset.country = code;
  root.setAttribute('aria-label', name);
  root.hidden = true;

  const flag = document.createElement('span');
  flag.className = 'destinos-globe-pin-flag';
  flag.setAttribute('aria-hidden', 'true');
  const img = document.createElement('img');
  img.src = `https://flagcdn.com/w80/${code.toLowerCase()}.png`;
  img.srcset = `https://flagcdn.com/w160/${code.toLowerCase()}.png 2x`;
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  flag.appendChild(img);

  const label = document.createElement('span');
  label.className = 'destinos-globe-pin-name';
  label.textContent = name;

  root.appendChild(flag);
  root.appendChild(label);
  return root;
}

/** Show only in-view, large-enough pins for this zoom (active country always). */
function syncGlobePinVisibility(map: MapLibreMap, pins: readonly GlobePin[], activeCode: string): void {
  if (pins.length === 0) return;
  const bounds = map.getBounds();
  const zoom = map.getZoom();
  const chosen = chooseVisibleDestinosPins(
    pins.map((pin) => {
      const point = map.project(pin.lngLat);
      return {
        code: pin.code,
        lngLat: pin.lngLat,
        area: pin.area,
        screen: { x: point.x, y: point.y },
      };
    }),
    {
      bounds: { contains: (lngLat) => bounds.contains(lngLat) },
      zoom,
      activeCode,
    },
  );
  for (const pin of pins) {
    const show = chosen.has(pin.code.toUpperCase());
    const el = pin.marker.getElement();
    el.hidden = !show;
    el.setAttribute('aria-hidden', show ? 'false' : 'true');
    if (show) el.removeAttribute('tabindex');
    else el.setAttribute('tabindex', '-1');
  }
}

export interface DestinosGlobeProps {
  /** ISO of the country whose profile opened the globe. */
  activeCode: string;
  language: string;
  className?: string;
  onSelectCountry?: (code: string) => void;
}

/**
 * Destinos pull-down view: a rotatable satellite globe with flag pins at
 * capitals. Pins stay sparse — only countries in view, preferring larger ones
 * until the member zooms in. The viewed country is outlined in platform blue.
 * MapTiler hybrid when `VITE_MAPTILER_KEY` is set; OSM raster otherwise.
 */
export function DestinosGlobe({
  activeCode,
  language,
  className,
  onSelectCountry,
}: DestinosGlobeProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const pinsRef = useRef<GlobePin[]>([]);
  const onSelectRef = useRef(onSelectCountry);
  onSelectRef.current = onSelectCountry;
  const activeCodeRef = useRef(activeCode);
  activeCodeRef.current = activeCode;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || mapRef.current) return;

    const active = capitalCoords(activeCode);
    const center: [number, number] = active ? [active[1], active[0]] : [13.2, -8.8];

    const map = new MapLibreMap({
      container: host,
      style: styleUrl(),
      center,
      zoom: 2.35,
      pitch: 0,
      bearing: 0,
      attributionControl: false,
      // Drag the sphere; the country sheet owns vertical pull.
      dragRotate: true,
      pitchWithRotate: false,
      maxPitch: 0,
    });
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');

    const refreshPins = () => {
      syncGlobePinVisibility(map, pinsRef.current, activeCodeRef.current);
    };

    map.on('load', () => {
      try {
        map.setProjection({
          type: ['interpolate', ['linear'], ['zoom'], 3, 'vertical-perspective', 8, 'mercator'],
        });
        setupSky(map);
        declutterHybridStyle(map);
      } catch (err) {
        console.error('[DestinosGlobe] projection/sky', err);
      }

      const lang = geoLanguage(language) as GeoLanguage;
      const pins: GlobePin[] = [];
      const current = activeCodeRef.current.toUpperCase();
      for (const [code, coords] of Object.entries(CAPITAL_COORDS)) {
        const country = countryByCode(code);
        if (!country) continue;
        const name = country.names[lang] || country.names.en || code;
        const el = flagPinElement(code, name, code === current);
        el.addEventListener('click', (event) => {
          event.stopPropagation();
          onSelectRef.current?.(code);
        });
        const lngLat: [number, number] = [coords[1], coords[0]];
        const marker = new Marker({ element: el, anchor: 'bottom' })
          .setLngLat(lngLat)
          .addTo(map);
        pins.push({
          code,
          lngLat,
          area: COUNTRY_FACTS[code]?.area ?? 0,
          marker,
        });
      }
      pinsRef.current = pins;
      refreshPins();

      try {
        syncActiveCountryOutline(map, current);
      } catch (err) {
        console.error('[DestinosGlobe] country outline', err);
      }

      if (active) {
        map.easeTo({ center: [active[1], active[0]], zoom: 3.1, duration: 900 });
      }
    });

    map.on('move', refreshPins);
    map.on('zoom', refreshPins);
    map.on('moveend', refreshPins);
    map.on('zoomend', refreshPins);
    // Style can reload (token / network); keep POI layers off.
    map.on('styledata', () => {
      try { declutterHybridStyle(map); } catch { /* ignore */ }
    });

    mapRef.current = map;
    return () => {
      map.off('move', refreshPins);
      map.off('zoom', refreshPins);
      map.off('moveend', refreshPins);
      map.off('zoomend', refreshPins);
      for (const pin of pinsRef.current) pin.marker.remove();
      pinsRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // Mount once per open — recreating would restart the globe animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Country change while the globe stays open: move camera, retarget blue outline, refresh pins.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const iso = activeCode.toUpperCase();
    for (const pin of pinsRef.current) {
      const el = pin.marker.getElement();
      el.classList.toggle('destinos-globe-pin--active', pin.code === iso);
    }
    try {
      syncActiveCountryOutline(map, iso);
    } catch (err) {
      console.error('[DestinosGlobe] country outline sync', err);
    }
    syncGlobePinVisibility(map, pinsRef.current, iso);
    const coords = capitalCoords(iso);
    if (coords) {
      map.easeTo({ center: [coords[1], coords[0]], zoom: 3.1, duration: 700 });
    }
  }, [activeCode]);

  return (
    <div className={`destinos-globe${className ? ` ${className}` : ''}`}>
      <div ref={hostRef} className="destinos-globe-canvas" role="presentation" />
    </div>
  );
}

export default DestinosGlobe;
