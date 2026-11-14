import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import {
  AttributionControl, Map as MapLibreMap, NavigationControl, setWorkerUrl,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre resolves its worker as `new URL('./maplibre-gl-worker.mjs',
// import.meta.url)`. Once bundled, `import.meta.url` is the app chunk's own
// URL, so that resolves to /assets/maplibre-gl-worker.mjs — a file Vite never
// emits. On an SPA that path does not even 404: the host rewrite answers 200
// with index.html, the worker fails to parse as a module, and nothing reports
// it. The visible damage is silent and total, because the worker is what loads
// vector tiles and glyphs: raster imagery still paints, but labels, 3D
// buildings and every GL layer never arrive, and `style.loaded()` never turns
// true — so the map's `load` event never fires and no layer is ever attached.
// `?worker&url` makes Vite emit a real worker bundle (its own imports included)
// and hand back the hashed URL it was written to.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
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
setWorkerUrl(maplibreWorkerUrl);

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

// `hybrid` = satellite imagery + vector road/place labels on top. It still
// carries the `maptiler_planet` vector source, so 3D buildings below keep
// working; plain `satellite` has imagery only and would drop them.
function styleUrl(): string | StyleSpecification {
  if (!MAPTILER_KEY) return OSM_FALLBACK_STYLE; // dev fallback — no terrain/3D without a key
  return `https://api.maptiler.com/maps/hybrid/style.json?key=${MAPTILER_KEY}`;
}

// MapTiler's vector planet source/schema — see maps/streets-v2*/style.json
// (source id) and tiles/v3/tiles.json (source-layer names). Hardcoded because
// they're part of MapTiler's public API contract, not this project's data.
const VECTOR_SOURCE_ID = 'maptiler_planet';
const BUILDING_SOURCE_LAYER = 'building';
const TERRAIN_SOURCE_ID = 'himmih-terrain';
const TERRAIN_EXAGGERATION = 1.4;

const USER_DOT_SOURCE = 'himmih-user-location';
const USER_ACCURACY_SOURCE = 'himmih-user-accuracy';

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
  userLocation?: UserLocation | null;
  /**
   * MapLibre's zoom/compass control. Defaults to on; turn it off for small
   * embedded maps, where it lands in the same corner as the host's own chrome.
   * (Attribution is not covered by this — MapTiler/OSM require it on every map.)
   */
  controls?: boolean;
  /**
   * Initial only, like center/zoom/pitch/bearing. Switches MapLibre's globe
   * projection on — a spinnable 3D Earth at low zoom that MapLibre itself
   * interpolates into the ordinary flat satellite view as the camera zooms
   * in, with no manual toggling needed. Implies `lightweight` (a globe camera
   * that starts pulled back over the whole planet has no use for terrain or
   * building massing it'll never be close enough to see).
   */
  globe?: boolean;
  /**
   * Skips terrain and 3D building extrusion — the two heaviest things this
   * engine can render — while staying on the ordinary flat mercator
   * projection. For maps that want the plain satellite-photo look without
   * `globe`'s sphere, e.g. a small view that's always zoomed into one
   * neighbourhood and would never show either anyway.
   */
  lightweight?: boolean;
  /**
   * When true (default), draw extruded vector building massing on top of the
   * satellite hybrid. When false, keep terrain + sky but leave roofs and
   * streets as the real MapTiler satellite photo — the closest licensed look
   * to Google Maps satellite 3D without Google Photorealistic 3D Tiles.
   */
  buildingExtrusion?: boolean;
  /** Eases the camera to follow `userLocation`, ignoring GPS jitter under ~5m. */
  followUser?: boolean;
  onReady?: (map: MapLibreMap) => void;
  /** Fired when the map cannot render at all (no WebGL context) — the caller
   *  is expected to show a message, since the container is otherwise blank. */
  onFatalError?: (message: string) => void;
}

export interface MapEngineHandle {
  getMap: () => MapLibreMap | null;
  flyTo: (camera: MapEngineCamera & { durationMs?: number }) => void;
  easeTo: (camera: MapEngineCamera & { durationMs?: number }) => void;
  setPerspective: (enabled: boolean) => void;
}

/**
 * Reusable 3D map shell — MapLibre GL + MapTiler satellite imagery, terrain,
 * 3D buildings, sky, and an animated user-location dot. Carries no
 * pin-specific logic; PinMapView layers geo_pins on top via pinGlLayer.ts.
 * Meant to be the one map engine every future module (Stories, Events,
 * Journeys, Businesses) mounts and adds its own layer to, rather than each
 * standing up its own MapLibre instance.
 */
export const MapEngine = forwardRef<MapEngineHandle, MapEngineProps>(function MapEngine(
  { className, center, zoom = 16, pitch = 60, bearing = -20, userLocation, controls = true, globe = false, lightweight = false, buildingExtrusion = true, followUser, onReady, onFatalError },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const pulseFrameRef = useRef<number>(0);
  const lastFollowedAtRef = useRef<UserLocation | null>(null);
  const buildingExtrusionRef = useRef(buildingExtrusion);
  buildingExtrusionRef.current = buildingExtrusion;

  useImperativeHandle(ref, () => ({
    getMap: () => mapRef.current,
    flyTo: ({ durationMs, ...camera }) => mapRef.current?.flyTo({ ...camera, duration: durationMs ?? 1200, essential: true }),
    easeTo: ({ durationMs, ...camera }) => mapRef.current?.easeTo({ ...camera, duration: durationMs ?? 600, essential: true }),
    setPerspective: (enabled) => mapRef.current?.easeTo({
      pitch: enabled ? 58 : 0,
      bearing: enabled ? -18 : 0,
      duration: 900,
      essential: true,
    }),
  }), []);

  // Map is created once. Initial camera changes do not tear it down — callers
  // use the imperative handle to move the camera afterwards.
  useEffect(() => {
    if (!containerRef.current) return;

    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container: containerRef.current,
        style: styleUrl(),
        center,
        zoom,
        pitch,
        bearing,
        // Crisper edges on terrain / optional building extrusions.
        canvasContextAttributes: { antialias: true },
        maxPitch: 85,
        // Placed manually below — MapLibre's default corner for it is
        // bottom-right, which is exactly where the recenter button sits.
        attributionControl: false,
      });
    } catch (err) {
      // MapLibre needs a WebGL 2 context. When the browser refuses one — GPU
      // acceleration off, or too many live WebGL contexts across open tabs,
      // which Chrome caps — the constructor throws and the container is left
      // empty. Without this the page renders as a silent blank rectangle.
      onFatalError?.(err instanceof Error ? err.message : String(err));
      return;
    }

    if (controls) map.addControl(new NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
    map.addControl(new AttributionControl({ compact: true }), 'bottom-left');

    map.on('error', (e) => console.error('[MapEngine]', e.error ?? e));
    map.on('webglcontextlost', () => onFatalError?.('WebGL context lost'));

    map.on('load', () => {
      // Neither a style/terrain failure nor one bad layer may take the rest of
      // the map down with it — and MapLibre fires `load` from inside its own
      // render loop, where a thrown listener error is swallowed rather than
      // reported, so anything uncaught here would vanish without a trace.
      try {
        if (globe) {
          // The bare string `'globe'` is NOT a real projection value in this
          // MapLibre version — passing it is silently ignored and the map
          // stays flat mercator. The actual terminal projections are
          // `'mercator'` and `'vertical-perspective'` (the true rotatable
          // sphere); a true globe-at-low-zoom/flat-at-high-zoom map is this
          // zoom-keyed interpolation between the two, straight from
          // MapLibre's own style-spec reference example for `projection`.
          map.setProjection({
            // Preserve visible Earth curvature through regional zooms.
            type: ['interpolate', ['linear'], ['zoom'], 3, 'vertical-perspective', 8, 'mercator'],
          });
        }
        if (lightweight) {
          // No terrain/building setup at all — either the camera routinely
          // small enough that the plain photo is the whole point. MapLibre
          // still grows the atmospheric edge glow on its own once sky is set.
          setupSky(map);
        } else {
          // Terrain always; extruded massing only when the caller wants it.
          // Pins street-walk uses the raw satellite so roofs/streets are real
          // photography (Google Photorealistic 3D Tiles need a separate billed key).
          setupTerrainAndBuildings(map, { extrudeBuildings: buildingExtrusionRef.current });
        }
      } catch (err) { console.error('[MapEngine] terrain/buildings', err); }
      try { onReady?.(map); } catch (err) { console.error('[MapEngine] onReady', err); }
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
      if (map.getLayer('himmih-user-pulse')) {
        map.setPaintProperty('himmih-user-pulse', 'circle-radius', 8 + t * 22);
        map.setPaintProperty('himmih-user-pulse', 'circle-opacity', 0.55 * (1 - t));
      }
      pulseFrameRef.current = requestAnimationFrame(tick);
    };
    pulseFrameRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(pulseFrameRef.current);
  }, [userLocation != null]); // eslint-disable-line react-hooks/exhaustive-deps

  // `himmih-map` scopes the restyling of MapLibre's own controls in spatial.css
  // so it can't reach any other MapLibre instance mounted elsewhere.
  return <div ref={containerRef} className={`himmih-map ${className ?? ''}`} />;
});

function setupTerrainAndBuildings(
  map: MapLibreMap,
  opts: { extrudeBuildings: boolean } = { extrudeBuildings: true },
): void {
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

  // Insert buildings below the first label layer so text and POI icons stay
  // legible on top of them, instead of buried under a building. (No hillshade
  // layer: the satellite basemap already carries real terrain shading, and
  // stacking a synthetic one on top only greys the imagery out.)
  const beforeId = map.getStyle().layers?.find((l) => l.type === 'symbol')?.id;

  if (
    opts.extrudeBuildings
    && map.getSource(VECTOR_SOURCE_ID)
    && !map.getLayer('himmih-3d-buildings')
  ) {
    map.addLayer({
      id: 'himmih-3d-buildings',
      type: 'fill-extrusion',
      source: VECTOR_SOURCE_ID,
      'source-layer': BUILDING_SOURCE_LAYER,
      // Street level only. At a city-wide zoom every roof in frame extrudes at
      // once and the satellite photo disappears under a field of grey blocks —
      // the imagery is the point of this basemap, so the massing only earns its
      // place close in, where it reads as depth rather than clutter.
      minzoom: 15,
      paint: {
        // Taller buildings read lighter, shorter ones darker — real massing
        // instead of a flat colour block, so the skyline actually reads at a
        // glance. Neutral greys rather than blue: over satellite imagery a
        // tinted extrusion reads as a rendering artefact, not as a building.
        'fill-extrusion-color': [
          'interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6],
          0, '#5c6169',
          40, '#868c95',
          120, '#c2c8d0',
        ],
        // MapLibre's built-in per-face lighting gradient — turns flat colour
        // fills into shaded, genuinely three-dimensional-looking massing.
        'fill-extrusion-vertical-gradient': true,
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 6],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        // Translucent enough that the real roof shows through the massing, so
        // buildings read as volume added to the photo rather than paint over it.
        'fill-extrusion-opacity': 0.55,
      },
    }, beforeId);
  }

  setupSky(map);
}

// Sky is a Map-level property (map.setSky), not an addLayer type, in this
// MapLibre version. Daylight tones, because the basemap is satellite imagery
// shot in daylight — a night sky above it would read as a broken composite.
// Under globe projection this is also what draws the atmospheric halo around
// the sphere's edge.
function setupSky(map: MapLibreMap): void {
  map.setSky({
    'sky-color': '#3f7dbf',
    'horizon-color': '#cfe3f5',
    'fog-color': '#dbe7f2',
    'horizon-fog-blend': 0.5,
    'sky-horizon-blend': 0.8,
    'atmosphere-blend': 0.5,
  });
}

function ensureUserLocationLayers(map: MapLibreMap): void {
  if (!map.getSource(USER_ACCURACY_SOURCE)) {
    map.addSource(USER_ACCURACY_SOURCE, { type: 'geojson', data: emptyFC() });
    map.addLayer({
      id: 'himmih-user-accuracy',
      type: 'fill',
      source: USER_ACCURACY_SOURCE,
      paint: { 'fill-color': '#1d9bf0', 'fill-opacity': 0.12 },
    });
  }
  if (!map.getSource(USER_DOT_SOURCE)) {
    map.addSource(USER_DOT_SOURCE, { type: 'geojson', data: emptyFC() });
    map.addLayer({
      id: 'himmih-user-pulse',
      type: 'circle',
      source: USER_DOT_SOURCE,
      paint: { 'circle-color': '#1d9bf0', 'circle-radius': 8, 'circle-opacity': 0.5 },
    });
    map.addLayer({
      id: 'himmih-user-dot',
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
