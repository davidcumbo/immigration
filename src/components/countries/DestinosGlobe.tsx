import React, { useEffect, useRef } from 'react';
import {
  AttributionControl,
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type FilterSpecification,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import {
  GLOBE_OVERVIEW_ZOOM,
  destinosCameraDuration,
  destinosCameraEasing,
  isGlobeOverviewSheet,
  sheetBottomPadPx,
  visibleMapPadding,
  zoomForCountryArea,
} from '../../lib/destinosGlobeCamera';
import { chooseVisibleDestinosPins, pinMinGapForZoom } from '../../lib/destinosGlobePins';
import { SHEET_MINI_VH, SHEET_PEEK_VH } from '../../lib/destinosGlobeSheet';
import {
  MAPTILER_INTERACTIVE_STYLE,
  SATELLITE_RASTER_ENHANCE,
  maptilerStyleUrl,
  platformPoiLayerIds,
  satelliteRasterLayerIds,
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
  // Pure satellite — vivid imagery; no street/POI overlay.
  return maptilerStyleUrl(MAPTILER_INTERACTIVE_STYLE, key);
}

/** Atmosphere ring around the sphere (reference: soft blue glow on the limb). */
function setupSky(map: MapLibreMap): void {
  map.setSky({
    'sky-color': '#02060e',
    'horizon-color': '#1d9bf0',
    'fog-color': '#061018',
    'horizon-fog-blend': 0.72,
    'sky-horizon-blend': 0.92,
    'atmosphere-blend': 0.78,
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
  // Destinos: no base-map place/country labels under our flag pins (keeps the view clean).
  for (const layer of style.layers) {
    if (layer.type !== 'symbol') continue;
    const id = layer.id.toLowerCase();
    if (!(id.includes('place') || id.includes('country') || id.includes('label') || id.includes('admin'))) {
      continue;
    }
    if (!map.getLayer(layer.id)) continue;
    try {
      map.setLayoutProperty(layer.id, 'visibility', 'none');
    } catch {
      /* ignore */
    }
  }
}

/** Make satellite rasters sharper and more colourful (platform-wide look). */
function enhanceSatelliteImagery(map: MapLibreMap): void {
  const style = map.getStyle();
  if (!style?.layers) return;
  const ids = satelliteRasterLayerIds(style.layers);
  const targets = ids.length > 0
    ? ids
    : style.layers.filter((layer) => layer.type === 'raster').map((layer) => layer.id);
  for (const id of targets) {
    if (!map.getLayer(id)) continue;
    try {
      map.setPaintProperty(id, 'raster-saturation', SATELLITE_RASTER_ENHANCE.saturation);
      map.setPaintProperty(id, 'raster-contrast', SATELLITE_RASTER_ENHANCE.contrast);
      map.setPaintProperty(id, 'raster-brightness-min', SATELLITE_RASTER_ENHANCE.brightnessMin);
      map.setPaintProperty(id, 'raster-brightness-max', SATELLITE_RASTER_ENHANCE.brightnessMax);
      map.setPaintProperty(id, 'raster-resampling', 'linear');
    } catch {
      /* layer may not support these paints */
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

/** Blue fill + outline on the map for the country being viewed (never on the pin). */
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
        'fill-opacity': 0.28,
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
        'line-width': 3.25,
        'line-opacity': 1,
      },
    });
    return;
  }
  if (map.getLayer(COUNTRY_FILL)) map.setFilter(COUNTRY_FILL, filter);
  if (map.getLayer(COUNTRY_LINE)) map.setFilter(COUNTRY_LINE, filter);
}

type LonLat = [number, number];

function extendBoundsFromGeometry(
  bounds: LngLatBounds,
  geometry: { type: string; coordinates: unknown },
): void {
  if (geometry.type === 'Point') {
    bounds.extend(geometry.coordinates as LonLat);
    return;
  }
  if (geometry.type === 'MultiPoint' || geometry.type === 'LineString') {
    for (const point of geometry.coordinates as LonLat[]) bounds.extend(point);
    return;
  }
  if (geometry.type === 'MultiLineString' || geometry.type === 'Polygon') {
    for (const ring of geometry.coordinates as LonLat[][]) {
      for (const point of ring) bounds.extend(point);
    }
    return;
  }
  if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates as LonLat[][][]) {
      for (const ring of poly) {
        for (const point of ring) bounds.extend(point);
      }
    }
  }
}

/**
 * Auto-scroll the camera so the active country sits in the centre of the
 * visible map (above the sheet). Prefer fitting the country outline; fall
 * back to the capital when tiles are not ready yet.
 */
function centerActiveCountry(
  map: MapLibreMap,
  code: string,
  sheetCoverVh: number,
  durationMs: number,
): void {
  const iso = code.toUpperCase();
  const height = map.getContainer().clientHeight || window.innerHeight;
  const padding = visibleMapPadding(sheetCoverVh, height);
  const area = COUNTRY_FACTS[iso]?.area ?? 0;

  if (map.getSource(COUNTRY_SOURCE)) {
    try {
      const features = map.querySourceFeatures(COUNTRY_SOURCE, {
        sourceLayer: 'administrative',
        filter: activeCountryFilter(iso),
      });
      if (features.length > 0) {
        const bounds = new LngLatBounds();
        for (const feature of features) {
          if (feature.geometry) {
            extendBoundsFromGeometry(bounds, feature.geometry as { type: string; coordinates: unknown });
          }
        }
        if (!bounds.isEmpty()) {
          map.stop();
          map.fitBounds(bounds, {
            padding,
            duration: destinosCameraDuration(durationMs),
            easing: destinosCameraEasing,
            maxZoom: Math.max(zoomForCountryArea(area), 3.2),
            essential: true,
          });
          return;
        }
      }
    } catch {
      /* tiles may not be ready — capital fallback below */
    }
  }

  const coords = capitalCoords(iso);
  if (!coords) return;
  map.stop();
  map.easeTo({
    center: [coords[1], coords[0]],
    zoom: zoomForCountryArea(area),
    padding,
    duration: destinosCameraDuration(durationMs),
    easing: destinosCameraEasing,
    essential: true,
  });
}

/**
 * Second pull-down: zoom out to the space globe — sphere Earth with the
 * country's hemisphere centred in the visible area above the mini strip.
 */
function showGlobeOverview(
  map: MapLibreMap,
  code: string,
  sheetCoverVh: number,
  durationMs: number,
): void {
  const iso = code.toUpperCase();
  const coords = capitalCoords(iso);
  const height = map.getContainer().clientHeight || window.innerHeight;
  const padding = visibleMapPadding(sheetCoverVh || SHEET_MINI_VH, height, 16);
  const center: [number, number] = coords ? [coords[1], coords[0]] : [0, 12];
  map.stop();
  map.easeTo({
    center,
    zoom: GLOBE_OVERVIEW_ZOOM,
    padding,
    duration: destinosCameraDuration(durationMs),
    easing: destinosCameraEasing,
    essential: true,
  });
}

/** Drive the camera from the sheet height: mini → sphere; otherwise → country. */
function syncCameraToSheet(
  map: MapLibreMap,
  code: string,
  sheetCoverVh: number,
  durationMs: number,
): void {
  if (isGlobeOverviewSheet(sheetCoverVh)) {
    showGlobeOverview(map, code, sheetCoverVh, durationMs);
    return;
  }
  centerActiveCountry(map, code, sheetCoverVh, durationMs);
}

/** Flag pin — same look for every country; delimitation lives on the map outline. */
function flagPinElement(code: string, name: string): HTMLElement {
  const root = document.createElement('button');
  root.type = 'button';
  root.className = 'destinos-globe-pin is-off';
  root.dataset.country = code;
  root.setAttribute('aria-label', name);
  root.setAttribute('aria-hidden', 'true');
  root.tabIndex = -1;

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
function syncGlobePinVisibility(
  map: MapLibreMap,
  pins: readonly GlobePin[],
  activeCode: string,
  sheetCoverVh: number,
): void {
  if (pins.length === 0) return;
  const bounds = map.getBounds();
  const zoom = map.getZoom();
  const center = map.getCenter();
  const canvas = map.getCanvas();
  const width = canvas.clientWidth || canvas.width || 0;
  const height = canvas.clientHeight || canvas.height || 0;
  const bottomPad = sheetBottomPadPx(sheetCoverVh, height);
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
      minGapPx: pinMinGapForZoom(zoom),
      center: { lng: center.lng, lat: center.lat },
      // Only the map above the country sheet — never pins under the card or in the status bar.
      viewport: {
        left: 0,
        top: 0,
        right: width,
        bottom: Math.max(0, height - bottomPad),
      },
    },
  );
  for (const pin of pins) {
    const show = chosen.has(pin.code.toUpperCase());
    const el = pin.marker.getElement();
    el.classList.toggle('is-off', !show);
    el.setAttribute('aria-hidden', show ? 'false' : 'true');
    el.tabIndex = show ? 0 : -1;
  }
}

export interface DestinosGlobeProps {
  /** ISO of the country whose profile opened the globe. */
  activeCode: string;
  language: string;
  /** How much of the viewport the country sheet covers (vh) — pads the camera. */
  sheetCoverVh?: number;
  className?: string;
  onSelectCountry?: (code: string) => void;
}

/**
 * Destinos pull-down view: a rotatable satellite globe with flag pins at
 * capitals. First open centres the country; a second pull (mini sheet) zooms
 * out to the space sphere (atmosphere + stars). The viewed country is
 * delimited only by the blue map outline (not the pin). MapTiler satellite
 * (vivid / sharp) when `VITE_MAPTILER_KEY` is set; OSM raster otherwise.
 */
export function DestinosGlobe({
  activeCode,
  language,
  sheetCoverVh = SHEET_PEEK_VH,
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
  const sheetCoverRef = useRef(sheetCoverVh);
  sheetCoverRef.current = sheetCoverVh;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || mapRef.current) return;

    const active = capitalCoords(activeCode);
    const area = COUNTRY_FACTS[activeCode.toUpperCase()]?.area ?? 0;
    const center: [number, number] = active ? [active[1], active[0]] : [13.2, -8.8];

    const map = new MapLibreMap({
      container: host,
      style: styleUrl(),
      center,
      zoom: zoomForCountryArea(area),
      pitch: 0,
      bearing: 0,
      attributionControl: false,
      // Retina tiles → sharper satellite on phones.
      pixelRatio: Math.min(typeof window !== 'undefined' ? (window.devicePixelRatio || 2) : 2, 3),
      // Drag the sphere; the country sheet owns vertical pull.
      dragRotate: true,
      pitchWithRotate: false,
      maxPitch: 0,
    });
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');

    const refreshPins = () => {
      syncGlobePinVisibility(map, pinsRef.current, activeCodeRef.current, sheetCoverRef.current);
    };

    const runCamera = (durationMs: number) => {
      syncCameraToSheet(map, activeCodeRef.current, sheetCoverRef.current, durationMs);
    };

    map.on('load', () => {
      try {
        // Native globe → true sphere at low zoom (reference), soft falloff to mercator when close.
        map.setProjection({ type: 'globe' });
        setupSky(map);
        declutterHybridStyle(map);
        enhanceSatelliteImagery(map);
      } catch (err) {
        console.error('[DestinosGlobe] projection/sky', err);
        try {
          map.setProjection({
            type: ['interpolate', ['linear'], ['zoom'], 4, 'vertical-perspective', 7, 'mercator'],
          });
          setupSky(map);
          enhanceSatelliteImagery(map);
        } catch { /* ignore */ }
      }

      const lang = geoLanguage(language) as GeoLanguage;
      const pins: GlobePin[] = [];
      for (const [code, coords] of Object.entries(CAPITAL_COORDS)) {
        const country = countryByCode(code);
        if (!country) continue;
        const name = country.names[lang] || country.names.en || code;
        const el = flagPinElement(code, name);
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
        syncActiveCountryOutline(map, activeCodeRef.current);
      } catch (err) {
        console.error('[DestinosGlobe] country outline', err);
      }

      // Soft open: peek → country centre; mini → space globe.
      runCamera(1100);
      // One gentle re-fit when country tiles paint (avoids a second hard kick).
      map.once('idle', () => {
        if (!isGlobeOverviewSheet(sheetCoverRef.current)) runCamera(900);
      });
    });

    map.on('move', refreshPins);
    map.on('zoom', refreshPins);
    map.on('moveend', refreshPins);
    map.on('zoomend', refreshPins);
    // Style can reload (token / network); keep POIs off and satellite vivid.
    map.on('styledata', () => {
      try {
        declutterHybridStyle(map);
        enhanceSatelliteImagery(map);
      } catch { /* ignore */ }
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

  // Country change while the globe stays open: blue map outline + camera (pin look unchanged).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const iso = activeCode.toUpperCase();
    try {
      syncActiveCountryOutline(map, iso);
    } catch (err) {
      console.error('[DestinosGlobe] country outline sync', err);
    }
    syncGlobePinVisibility(map, pinsRef.current, iso, sheetCoverRef.current);
    syncCameraToSheet(map, iso, sheetCoverRef.current, 1000);
  }, [activeCode]);

  // Second pull (mini) → space globe; swipe back up → re-centre the country.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    // Longer ease into / out of the sphere so the pull feels continuous with the sheet.
    syncCameraToSheet(
      map,
      activeCodeRef.current,
      sheetCoverVh,
      isGlobeOverviewSheet(sheetCoverVh) ? 1200 : 1000,
    );
    syncGlobePinVisibility(map, pinsRef.current, activeCodeRef.current, sheetCoverVh);
  }, [sheetCoverVh]);

  const spaceClass = isGlobeOverviewSheet(sheetCoverVh) ? ' destinos-globe--space' : '';

  return (
    <div className={`destinos-globe${spaceClass}${className ? ` ${className}` : ''}`}>
      <div ref={hostRef} className="destinos-globe-canvas" role="presentation" />
    </div>
  );
}

export default DestinosGlobe;
