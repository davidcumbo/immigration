import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
// maplibre-gl v6 ships named exports only — there is no default export.
import { Map as MapLibreMap, Marker, NavigationControl, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { ArrowLeft, Loader2, Map as MapIcon } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useSpatialSession } from '../../spatial-engine';
import { getNearbyPins, nearbyPinsQueryKey } from '../../lib/geoPinsClient';
import { PinDetailSheet } from './PinDetailSheet';
import { pinCategoryDef, type NearbyGeoPin } from '../../types/geoPin';
import './spatial.css';

// MapTiler serves the vector basemap (OpenStreetMap data). The key is a
// publishable client-side key — it necessarily ships in the bundle, which is
// how MapTiler is designed to work — so the protection that actually matters
// is the domain allow-list configured on the MapTiler account, not secrecy.
// It is read from an env var so it can be rotated without a code change.
const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY as string | undefined;

// Raster OpenStreetMap tiles, used only when no MapTiler key is configured
// (e.g. a local build without .env). tile.openstreetmap.org is the OSM
// Foundation's own server and its usage policy rules out heavy application
// traffic, so this is a development fallback, never the production path.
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

// dataviz-dark: a dark, low-chroma basemap. Chosen over the default street map
// so the map reads as part of the platform's dark theme and the coloured pin
// markers are the brightest thing on screen instead of competing with roads.
const MAP_STYLE: string | StyleSpecification = MAPTILER_KEY
  ? `https://api.maptiler.com/maps/dataviz-dark/style.json?key=${MAPTILER_KEY}`
  : OSM_FALLBACK_STYLE;

export function PinMapView() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const session = useSpatialSession();
  const queryClient = useQueryClient();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const userMarkerRef = useRef<Marker | null>(null);
  const centredRef = useRef(false);

  const [selected, setSelected] = useState<NearbyGeoPin | null>(null);

  useEffect(() => {
    session.start();
    return () => session.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pose = session.pose;
  const queryKey = pose ? nearbyPinsQueryKey(pose.latitude, pose.longitude) : ['geo-pins-nearby', 0, 0] as const;
  const { data: pins = [], isLoading, refetch } = useQuery({
    queryKey,
    queryFn: () => getNearbyPins(pose!.latitude, pose!.longitude),
    enabled: !!pose,
  });

  // Create the map once; never re-create it on data changes.
  useEffect(() => {
    if (mapRef.current || !containerRef.current) return;
    const map = new MapLibreMap({
      container: containerRef.current,
      style: MAP_STYLE,
      center: [-9.1393, 38.7223],
      zoom: 16,
      attributionControl: { compact: true },
    });
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; };
  }, []);

  // Recentre on the first real fix only, so the map doesn't fight the user
  // panning around afterwards.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pose) return;

    if (!centredRef.current) {
      map.setCenter([pose.longitude, pose.latitude]);
      centredRef.current = true;
    }

    if (!userMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'immih-pin-me';
      userMarkerRef.current = new Marker({ element: el });
    }
    userMarkerRef.current.setLngLat([pose.longitude, pose.latitude]).addTo(map);
  }, [pose]);

  // Re-render pin markers whenever the nearby set changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = pins.map((pin) => {
      const category = pinCategoryDef(pin.category);
      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', pin.title);
      el.className = `immih-pin-marker ${category.bg}`;
      el.addEventListener('click', (event) => {
        event.stopPropagation();
        setSelected(pin);
      });
      return new Marker({ element: el })
        .setLngLat([pin.longitude, pin.latitude])
        .addTo(map);
    });

    return () => { markersRef.current.forEach((marker) => marker.remove()); markersRef.current = []; };
  }, [pins]);

  return (
    <div className="min-h-screen bg-background text-foreground p-4 md:p-8">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center gap-4 mb-6 py-6 border-b border-border">
          <button onClick={() => navigate('/pins')} className="p-2 bg-surface border border-border rounded-sm text-foreground hover:border-accent/30 transition-all">
            <ArrowLeft size={16} />
          </button>
          <div className="w-12 h-12 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
            <MapIcon size={22} className="text-accent" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-foreground mb-1">{t('pinsMap')}</h1>
            <p className="text-muted-foreground text-sm font-semibold">{t('pinsRadiusLabel')}</p>
          </div>
        </div>

        <div className="relative bg-surface border border-border rounded-sm overflow-hidden">
          <div ref={containerRef} className="w-full h-[60vh] min-h-[320px]" />
          {(!pose || isLoading) && (
            <div className="absolute inset-0 flex items-center justify-center bg-background/70 pointer-events-none">
              <div className="flex items-center gap-2">
                <Loader2 size={18} className="animate-spin text-accent" />
                <span className="text-xs font-bold text-muted-foreground">{t('pinsCapturingLocation')}</span>
              </div>
            </div>
          )}
        </div>

        {session.status === 'error' && (
          <p className="text-sm font-semibold text-red-500 mt-4">{t('pinsLocationError')}</p>
        )}
      </div>

      {selected && (
        <PinDetailSheet
          pin={selected}
          currentUserId={user?.id ?? null}
          isAdmin={profile?.role === 'admin'}
          onClose={() => setSelected(null)}
          onChanged={() => { refetch(); queryClient.invalidateQueries({ queryKey: ['geo-pins-nearby'] }); }}
        />
      )}
    </div>
  );
}
