import React, { useEffect, useRef } from 'react';
import {
  AttributionControl,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { CAPITAL_COORDS, capitalCoords } from '../../lib/geo/capitalCoords.generated';
import { countryByCode, geoLanguage } from '../../lib/geo/countries';
import type { GeoLanguage } from '../../lib/geo/types';
import './destinosGlobe.css';

setWorkerUrl(maplibreWorkerUrl);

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

function styleUrl(): string | StyleSpecification {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const key = typeof env?.VITE_MAPTILER_KEY === 'string' ? env.VITE_MAPTILER_KEY.trim() : '';
  if (key.length < 8) return OSM_FALLBACK_STYLE;
  return `https://api.maptiler.com/maps/hybrid/style.json?key=${encodeURIComponent(key)}`;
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

function flagPinElement(code: string, name: string, active: boolean): HTMLElement {
  const root = document.createElement('button');
  root.type = 'button';
  root.className = `destinos-globe-pin${active ? ' destinos-globe-pin--active' : ''}`;
  root.setAttribute('aria-label', name);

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

export interface DestinosGlobeProps {
  /** ISO of the country whose profile opened the globe. */
  activeCode: string;
  language: string;
  className?: string;
  onSelectCountry?: (code: string) => void;
}

/**
 * Destinos pull-down view: a rotatable satellite globe with flag pins at each
 * capital. MapTiler hybrid when `VITE_MAPTILER_KEY` is set; OSM raster otherwise.
 */
export function DestinosGlobe({
  activeCode,
  language,
  className,
  onSelectCountry,
}: DestinosGlobeProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const onSelectRef = useRef(onSelectCountry);
  onSelectRef.current = onSelectCountry;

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

    map.on('load', () => {
      try {
        map.setProjection({
          type: ['interpolate', ['linear'], ['zoom'], 3, 'vertical-perspective', 8, 'mercator'],
        });
        setupSky(map);
      } catch (err) {
        console.error('[DestinosGlobe] projection/sky', err);
      }

      const lang = geoLanguage(language) as GeoLanguage;
      const markers: Marker[] = [];
      for (const [code, coords] of Object.entries(CAPITAL_COORDS)) {
        const country = countryByCode(code);
        if (!country) continue;
        const name = country.names[lang] || country.names.en || code;
        const el = flagPinElement(code, name, code === activeCode.toUpperCase());
        el.addEventListener('click', (event) => {
          event.stopPropagation();
          onSelectRef.current?.(code);
        });
        const marker = new Marker({ element: el, anchor: 'bottom' })
          .setLngLat([coords[1], coords[0]])
          .addTo(map);
        markers.push(marker);
      }
      markersRef.current = markers;

      if (active) {
        map.easeTo({ center: [active[1], active[0]], zoom: 3.1, duration: 900 });
      }
    });

    mapRef.current = map;
    return () => {
      for (const marker of markersRef.current) marker.remove();
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // Mount once per open — recreating would restart the globe animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`destinos-globe${className ? ` ${className}` : ''}`}>
      <div ref={hostRef} className="destinos-globe-canvas" role="presentation" />
    </div>
  );
}

export default DestinosGlobe;
