import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import {
  Map as MapLibreMap, NavigationControl, type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// Named import, not the bare `GeoJSON.*` global namespace: this project's
// tsconfig restricts `types` to `["vite/client"]`, which turns off automatic
// ambient inclusion of @types/geojson, so the global namespace isn't reliably
// visible here even though it works inside maplibre-gl's own .d.ts files.
import type { FeatureCollection } from 'geojson';
import { destinationPoint, distanceMeters } from '../../spatial-engine/geoMath';
import './spatial.css';

// MapTiler serves the vector basemap. The key is a publishable client-side
// key by design (it necessarily ships in the bundle) — the protection that
// matters is the domain allow-list configured on the MapTiler account, not
// secrecy. Read from an env var so it can be rotated without a code change.
const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY as string | undefined;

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

function styleUrl(dark: boolean): string | StyleSpecification {
  if (!MAPTILER_KEY) return OSM_FALLBACK_STYLE; // dev fallback — no terrain/3D without a key
  return `https://api.maptiler.com/maps/streets-v2${dark ? '-dark' : ''}/style.json?key=${MAPTILER_KEY}`;
}

// MapTiler's vector planet source/schema — see maps/streets-v2*/style.json
// (source id) and tiles/v3/tiles.json (source-layer names). Hardcoded because
// they're part of MapTiler's public API contract, not this project's data.
const VECTOR_SOURCE_ID = 'maptiler_planet';
const BUILDING_SOURCE_LAYER = 'building';
const TERRAIN_SOURCE_ID = 'immih-terrain';
const TERRAIN_EXAGGERATION = 1.4;

const USER_DOT_SOURCE = 'immih-user-location';
const USER_ACCURACY_SOURCE = 'immih-user-accuracy';

export interface MapEngineCamera {
  center?: [number, number];
  zoom?: number;
  pitch?: number;
  bearing?: number;
}

export interface UserLocation {
  lng: number;
  lat: number;
  accuracy?: number | null;
}

export interface MapEngineProps {
  className?: string;
  /** Initial camera only — later changes to these props do not move the map. */
  center: [number, number];
  zoom?: number;
  pitch?: number;
  bearing?: number;
  /** MapTiler light/dark variant. Defaults to true — the platform is dark-only (see Layout's `dark` class). */
  dark?: boolean;
  userLocation?: UserLocation | null;
  /** Eases the camera to follow `userLocation`, ignoring GPS jitter under ~5m. */
  followUser?: boolean;
  onReady?: (map: MapLibreMap) => void;
}

export interface MapEngineHandle {
  getMap: () => MapLibreMap | null;
  flyTo: (camera: MapEngineCamera & { durationMs?: number }) => void;
  easeTo: (camera: MapEngineCamera & { durationMs?: number }) => void;
}

/**
 * Reusable 3D map shell — MapLibre GL + MapTiler vector tiles, terrain,
 * hillshade, 3D buildings, sky, and an animated user-location dot. Carries no
 * pin-specific logic; PinMapView layers geo_pins on top via pinGlLayer.ts.
 * Meant to be the one map engine every future module (Stories, Events,
 * Journeys, Businesses) mounts and adds its own layer to, rather than each
 * standing up its own MapLibre instance.
 */
export const MapEngine = forwardRef<MapEngineHandle, MapEngineProps>(function MapEngine(
  { className, center, zoom = 16, pitch = 60, bearing = -20, dark = true, userLocation, followUser, onReady },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const pulseFrameRef = useRef<number>(0);
  const lastFollowedAtRef = useRef<UserLocation | null>(null);

  useImperativeHandle(ref, () => ({
    getMap: () => mapRef.current,
    flyTo: ({ durationMs, ...camera }) => mapRef.current?.flyTo({ ...camera, duration: durationMs ?? 1200, essential: true }),
    easeTo: ({ durationMs, ...camera }) => mapRef.current?.easeTo({ ...camera, duration: durationMs ?? 600, essential: true }),
  }), []);

  // Map is created once. `dark`/initial camera changes do not tear it down —
  // callers use the imperative handle to move the camera afterwards.
  useEffect(() => {
    if (!containerRef.current) return;
    const map = new MapLibreMap({
      container: containerRef.current,
      style: styleUrl(dark),
      center,
      zoom,
      pitch,
      bearing,
      // Crisper edges on the 3D building extrusions.
      canvasContextAttributes: { antialias: true },
      maxPitch: 75,
      attributionControl: { compact: true },
    });
    map.addControl(new NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');

    map.on('load', () => {
      setupTerrainAndBuildings(map);
      onReady?.(map);
    });

    mapRef.current = map;
    return () => {
      cancelAnimationFrame(pulseFrameRef.current);
      map.remove();
      mapRef.current = null;
    };
    // Intentionally mount-only: this component owns one Map instance for its
    // lifetime, matching the "smooth camera" brief (recreating the map on
    // every prop change would restart every animation and refetch every tile).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Animated user-location dot + accuracy circle, and optional camera-follow.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!userLocation) {
      cancelAnimationFrame(pulseFrameRef.current);
      (map.getSource(USER_DOT_SOURCE) as any)?.setData(emptyFC());
      (map.getSource(USER_ACCURACY_SOURCE) as any)?.setData(emptyFC());
      return;
    }

    const apply = () => {
      ensureUserLocationLayers(map);
      const dotSource = map.getSource(USER_DOT_SOURCE) as any;
      const accSource = map.getSource(USER_ACCURACY_SOURCE) as any;
      dotSource?.setData(pointFC([userLocation.lng, userLocation.lat]));
      accSource?.setData(
        userLocation.accuracy
          ? circlePolygonFC({ latitude: userLocation.lat, longitude: userLocation.lng }, userLocation.accuracy)
          : emptyFC()
      );

      if (followUser) {
        const last = lastFollowedAtRef.current;
        const moved = !last || distanceMeters(
          { latitude: last.lat, longitude: last.lng },
          { latitude: userLocation.lat, longitude: userLocation.lng }
        ) > 5;
        if (moved) {
          lastFollowedAtRef.current = userLocation;
          map.easeTo({ center: [userLocation.lng, userLocation.lat], duration: 700, essential: true });
        }
      }
    };

    if (map.isStyleLoaded()) apply();
    else map.once('load', apply);
  }, [userLocation, followUser]);

  // Single RAF loop for the breathing pulse — cheap regardless of how many
  // pins are on screen, since it only ever touches this one layer's paint
  // properties (see USER LOCATION in the brief: "animated blue pulse").
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation) return;

    const start = performance.now();
    const tick = (now: number) => {
      const t = ((now - start) % 2200) / 2200;
      if (map.getLayer('immih-user-pulse')) {
        map.setPaintProperty('immih-user-pulse', 'circle-radius', 8 + t * 22);
        map.setPaintProperty('immih-user-pulse', 'circle-opacity', 0.55 * (1 - t));
      }
      pulseFrameRef.current = requestAnimationFrame(tick);
    };
    pulseFrameRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(pulseFrameRef.current);
  }, [userLocation != null]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={containerRef} className={className} />;
});

function setupTerrainAndBuildings(map: MapLibreMap): void {
  if (!map.getSource(TERRAIN_SOURCE_ID) && MAPTILER_KEY) {
    map.addSource(TERRAIN_SOURCE_ID, {
      type: 'raster-dem',
      tiles: [`https://api.maptiler.com/tiles/terrain-rgb-v2/{z}/{x}/{y}.webp?key=${MAPTILER_KEY}`],
      tileSize: 256,
      maxzoom: 14,
      encoding: 'mapbox',
    });
  }
  if (map.getSource(TERRAIN_SOURCE_ID)) {
    map.setTerrain({ source: TERRAIN_SOURCE_ID, exaggeration: TERRAIN_EXAGGERATION });
  }

  // Insert hillshade/buildings below the first label layer so text and POI
  // icons stay legible on top of them, instead of buried under a building.
  const beforeId = map.getStyle().layers?.find((l) => l.type === 'symbol')?.id;

  if (map.getSource(TERRAIN_SOURCE_ID) && !map.getLayer('immih-hillshade')) {
    map.addLayer({
      id: 'immih-hillshade',
      type: 'hillshade',
      source: TERRAIN_SOURCE_ID,
      paint: { 'hillshade-exaggeration': 0.3 },
    }, beforeId);
  }

  if (map.getSource(VECTOR_SOURCE_ID) && !map.getLayer('immih-3d-buildings')) {
    map.addLayer({
      id: 'immih-3d-buildings',
      type: 'fill-extrusion',
      source: VECTOR_SOURCE_ID,
      'source-layer': BUILDING_SOURCE_LAYER,
      minzoom: 13,
      paint: {
        // Taller buildings read lighter, shorter ones darker — real massing
        // instead of a flat colour block, so the skyline actually reads at a
        // glance instead of blending into the basemap.
        'fill-extrusion-color': [
          'interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6],
          0, '#3a5570',
          40, '#5b7f9e',
          120, '#8fb4d1',
        ],
        // MapLibre's built-in per-face lighting gradient — turns flat colour
        // fills into shaded, genuinely three-dimensional-looking massing.
        'fill-extrusion-vertical-gradient': true,
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.9,
      },
    }, beforeId);
  }

  // Sky is a Map-level property (map.setSky), not an addLayer type, in this
  // MapLibre version — a blue-tinted atmosphere to match the platform accent
  // and the dark basemap, visible once tilted past the horizon.
  map.setSky({
    'sky-color': '#0a1520',
    'horizon-color': '#1d9bf0',
    'fog-color': '#0a1520',
    'horizon-fog-blend': 0.6,
    'sky-horizon-blend': 0.7,
    'atmosphere-blend': 0.6,
  });
}

function ensureUserLocationLayers(map: MapLibreMap): void {
  if (!map.getSource(USER_ACCURACY_SOURCE)) {
    map.addSource(USER_ACCURACY_SOURCE, { type: 'geojson', data: emptyFC() });
    map.addLayer({
      id: 'immih-user-accuracy',
      type: 'fill',
      source: USER_ACCURACY_SOURCE,
      paint: { 'fill-color': '#1d9bf0', 'fill-opacity': 0.12 },
    });
  }
  if (!map.getSource(USER_DOT_SOURCE)) {
    map.addSource(USER_DOT_SOURCE, { type: 'geojson', data: emptyFC() });
    map.addLayer({
      id: 'immih-user-pulse',
      type: 'circle',
      source: USER_DOT_SOURCE,
      paint: { 'circle-color': '#1d9bf0', 'circle-radius': 8, 'circle-opacity': 0.5 },
    });
    map.addLayer({
      id: 'immih-user-dot',
      type: 'circle',
      source: USER_DOT_SOURCE,
      paint: {
        'circle-color': '#1d9bf0',
        'circle-radius': 7,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });
  }
}

function emptyFC(): FeatureCollection {
  return { type: 'FeatureCollection', features: [] };
}

function pointFC(coord: [number, number]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: coord } }],
  };
}

/** A real geodesic polygon (not a pixel-radius hack), so the accuracy ring scales correctly with zoom/pitch. */
function circlePolygonFC(center: { latitude: number; longitude: number }, radiusMeters: number): FeatureCollection {
  const steps = 48;
  const coordinates: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const point = destinationPoint(center, (360 * i) / steps, radiusMeters);
    coordinates.push([point.longitude, point.latitude]);
  }
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [coordinates] } }],
  };
}
