import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Box, Globe2, Layers3, Loader2, LocateFixed, Search, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useSpatialSession } from '../../spatial-engine';
import { getNearbyPins, getWorldPins, MAP_PIN_RADIUS_METERS, nearbyPinsQueryKey } from '../../lib/geoPinsClient';
import { getNearbyTurismoStories, nearbyTurismoStoriesQueryKey } from '../../lib/turismoStoriesClient';
import { socialQueryOptions } from '../../lib/queryOptions';
import { PinDetailSheet } from './PinDetailSheet';
import type { NearbyGeoPin } from '../../types/geoPin';
import { MapEngine, type MapEngineHandle } from './MapEngine';
import { attachPinLayer, type PinGlLayerHandle } from './pinGlLayer';
import { attachStoryLayer, type StoryMarkerLayerHandle } from './storyMarkerLayer';
import { prefersReducedMotion } from '../../lib/reduceMotion';
import { useGoBack } from '../../hooks/useGoBack';
import './spatial.css';

const LISBON_FALLBACK: [number, number] = [-9.1393, 38.7223];
// Atlantic-centred start so Europe/Africa/the Americas are all in frame while
// the globe spins — a generic, pleasant "whole Earth" shot, not tied to any
// one user's location (which isn't known yet at this point anyway).
const SPACE_CENTER: [number, number] = [-20, 15];
const GROUND_ZOOM = 17;
const INTRO_FLIGHT_MS = 4000;
const SPIN_DEGREES_PER_FRAME = 0.05;

/**
 * Full-screen map for HIMMIH Pins — MapEngine's globe projection (satellite
 * Earth, no terrain/3D buildings) with geo_pins layered on via pinGlLayer.ts.
 * Opens pulled back over the whole planet, slowly spinning, then flies down
 * to the user's real position the moment it's known — MapLibre's own globe/
 * mercator interpolation is what turns that descent into flat satellite
 * imagery on arrival, not anything this view does by hand. This view owns the
 * data (fetch + selection); all map rendering lives in the two reusable
 * modules so a future module (Stories/Events/Journeys) can mount MapEngine
 * and attach its own layer the same way, without touching this file.
 */
export function PinMapView() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const goBack = useGoBack('/pins');
  const { user, profile } = useAuth();
  const session = useSpatialSession();
  const queryClient = useQueryClient();

  const engineRef = useRef<MapEngineHandle>(null);
  const layerRef = useRef<PinGlLayerHandle | null>(null);
  const storyLayerRef = useRef<StoryMarkerLayerHandle | null>(null);
  const pinsRef = useRef<NearbyGeoPin[]>([]);
  const [followUser, setFollowUser] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  const [selected, setSelected] = useState<NearbyGeoPin | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [perspective, setPerspective] = useState(false);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    session.start();
    return () => session.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pose = session.pose;
  const { data: worldPins = [], isLoading, refetch: refetchWorld } = useQuery({
    ...socialQueryOptions(),
    queryKey: ['geo-pins-world'],
    queryFn: getWorldPins,
  });
  const nearbyKey = pose
    ? nearbyPinsQueryKey(pose.latitude, pose.longitude, MAP_PIN_RADIUS_METERS)
    : ['geo-pins-nearby', 0, 0, MAP_PIN_RADIUS_METERS] as const;
  const { data: nearbyPins = [], refetch: refetchNearby } = useQuery({
    ...socialQueryOptions(),
    queryKey: nearbyKey,
    queryFn: () => getNearbyPins(pose!.latitude, pose!.longitude, MAP_PIN_RADIUS_METERS),
    enabled: !!pose,
  });
  // Nearby RPC rows carry live reactions and author data; use them to enrich
  // their matching world markers without removing distant globe pins.
  const pins = useMemo(() => {
    const enriched = new Map(nearbyPins.map((pin) => [pin.id, pin]));
    return worldPins.map((pin) => enriched.get(pin.id) ?? pin);
  }, [worldPins, nearbyPins]);
  pinsRef.current = pins;

  // Turismo stories share the map with the pins but not their scale: pins are AR
  // notes within metres, stories are places across the city (see the radius in
  // turismoStoriesClient), so they get their own query keyed far more coarsely.
  const storiesKey = pose
    ? nearbyTurismoStoriesQueryKey(pose.latitude, pose.longitude)
    : (['turismo-stories-nearby', 0, 0] as const);
  const { data: stories = [] } = useQuery({
    ...socialQueryOptions(),
    queryKey: storiesKey,
    queryFn: () => getNearbyTurismoStories(pose!.latitude, pose!.longitude),
    enabled: !!pose,
  });

  const searchResults = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    if (!term) return [];
    return pins.filter((pin) =>
      `${pin.title} ${pin.message ?? ''} ${pin.author_name ?? ''}`.toLocaleLowerCase().includes(term)
    ).slice(0, 6);
  }, [pins, search]);

  // `mapReady` is a dependency, not just a guard. MapEngine calls `onReady`
  // from a mount-only effect, so the callback it holds is the one from the
  // first render — its `pins`/`stories` are forever the initial empty arrays.
  // Syncing here instead, and re-running the moment the layers exist, means
  // whichever finishes first (query or map load) the layer still ends up with
  // the current data.
  useEffect(() => { if (mapReady) layerRef.current?.setPins(pins); }, [pins, mapReady]);
  useEffect(() => { if (mapReady) storyLayerRef.current?.setStories(stories); }, [stories, mapReady]);

  // Slow globe spin while nothing else is happening — stops the moment the
  // descent starts (`introDone` flips), and the flyTo below takes the bearing
  // back to 0 as part of that same animation.
  useEffect(() => {
    if (!mapReady || introDone) return;
    if (prefersReducedMotion()) return;
    const map = engineRef.current?.getMap();
    if (!map) return;
    let raf = 0;
    const spin = () => {
      map.setBearing((map.getBearing() + SPIN_DEGREES_PER_FRAME) % 360);
      raf = requestAnimationFrame(spin);
    };
    raf = requestAnimationFrame(spin);
    return () => cancelAnimationFrame(raf);
  }, [mapReady, introDone]);

  // The one-time "fall from space" descent: fires the instant a real position
  // is known, or onto the Lisbon fallback if location permission is denied —
  // either way the globe shouldn't spin forever with nothing to land on.
  useEffect(() => {
    if (!mapReady || introDone) return;
    if (pose) {
      setIntroDone(true);
      engineRef.current?.flyTo({
        center: [pose.longitude, pose.latitude], zoom: GROUND_ZOOM, pitch: 0, bearing: 0, durationMs: INTRO_FLIGHT_MS,
      });
      const timer = setTimeout(() => setFollowUser(true), INTRO_FLIGHT_MS + 200);
      return () => clearTimeout(timer);
    }
    if (session.status === 'error') {
      setIntroDone(true);
      engineRef.current?.flyTo({ center: LISBON_FALLBACK, zoom: 14, pitch: 0, bearing: 0, durationMs: INTRO_FLIGHT_MS });
    }
  }, [mapReady, pose, introDone, session.status]);

  const handleRecenter = () => {
    if (!pose) return;
    setFollowUser(true);
    engineRef.current?.easeTo({ center: [pose.longitude, pose.latitude], zoom: GROUND_ZOOM, pitch: 0, bearing: 0 });
  };

  const showEarth = () => {
    setFollowUser(false);
    setPerspective(false);
    engineRef.current?.flyTo({ center: SPACE_CENTER, zoom: 1.3, pitch: 0, bearing: 0, durationMs: 1800 });
  };

  const selectSearchResult = (pin: NearbyGeoPin) => {
    setSearch(pin.title);
    setSearchOpen(false);
    setSelected(pin);
    setFollowUser(false);
    engineRef.current?.flyTo({ center: [pin.longitude, pin.latitude], zoom: 18, pitch: perspective ? 58 : 0, durationMs: 1000 });
  };

  return (
    <div className="himmih-shell fixed inset-0 z-[60]">
      <MapEngine
        ref={engineRef}
        className="absolute inset-0"
        globe
        center={SPACE_CENTER}
        zoom={1.3}
        pitch={0}
        bearing={0}
        userLocation={pose ? { lng: pose.longitude, lat: pose.latitude, accuracy: pose.accuracy } : null}
        followUser={followUser}
        onFatalError={() => setMapFailed(true)}
        onReady={(map) => {
          layerRef.current = attachPinLayer(map, (pinId) => {
            const pin = pinsRef.current.find((p) => p.id === pinId);
            if (pin) setSelected(pin);
          });
          storyLayerRef.current = attachStoryLayer(map, (storyId) => {
            navigate(`/turismo?post=${storyId}`);
          });

          // A user drag/scroll/rotate is an explicit "let me look elsewhere" —
          // stop auto-recentring until they ask for it again (LocateFixed button).
          map.on('dragstart', () => setFollowUser(false));

          // Hands data loading back to the effects above, which see live state.
          setMapReady(true);
        }}
      />

      {/* Floating glass header, over the map rather than pushing it down —
          this is what makes it read as a map product, not a boxed widget.
          Text is literal white, not `text-foreground`: this route renders
          outside Layout, so the theme tokens resolve to the light palette while
          the glass stays dark — that combination was unreadable. */}
      <div className="himmih-topbar absolute top-0 left-0 right-0 p-3 md:p-4 flex items-start gap-2.5 pointer-events-none">
        <button
          onClick={goBack}
          aria-label={t('back')}
          className="himmih-glass himmih-ctrl pointer-events-auto w-11 h-11 flex items-center justify-center rounded-full"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="himmih-search himmih-glass pointer-events-auto rounded-2xl overflow-hidden">
          <div className="himmih-search-field flex items-center gap-3 px-4">
            <Search size={18} className="text-white/65 shrink-0" />
            <input
              value={search}
              onChange={(event) => { setSearch(event.target.value); setSearchOpen(true); }}
              onFocus={() => setSearchOpen(true)}
              placeholder={`${t('search')} ${t('pinsMap')}`}
              aria-label={`${t('search')} ${t('pinsMap')}`}
              className="min-w-0 flex-1 bg-transparent text-sm font-semibold text-white placeholder:text-white/55 outline-none"
            />
            {search && <button onClick={() => setSearch('')} aria-label={t('close')} className="text-white/65 hover:text-white"><X size={17} /></button>}
          </div>
          {searchOpen && search.trim() && (
            <div className="himmih-search-results border-t border-white/10 p-1.5">
              {searchResults.length ? searchResults.map((pin) => (
                <button key={pin.id} onClick={() => selectSearchResult(pin)} className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-white/10">
                  <span className="w-8 h-8 rounded-full bg-[#1d9bf0] text-black flex items-center justify-center shrink-0"><LocateFixed size={15} /></span>
                  <span className="min-w-0"><span className="block truncate text-sm font-bold text-white">{pin.title}</span><span className="block text-xs text-white/55">{Math.round(pin.distance_meters)} m</span></span>
                </button>
              )) : <p className="px-3 py-3 text-xs font-semibold text-white/55">No nearby pins found</p>}
            </div>
          )}
        </div>
      </div>

      <div className="himmih-map-tools absolute flex flex-col gap-2 pointer-events-auto">
        <button onClick={showEarth} aria-label="Show Earth" className="himmih-glass himmih-ctrl himmih-map-action"><Globe2 size={19} /><span>Earth</span></button>
        <button
          onClick={() => { const next = !perspective; setPerspective(next); engineRef.current?.setPerspective(next); }}
          aria-label={perspective ? 'Switch to 2D map' : 'Switch to 3D map'}
          aria-pressed={perspective}
          className={`himmih-glass himmih-ctrl himmih-map-action ${perspective ? 'himmih-ctrl-on' : ''}`}
        ><Box size={19} /><span>{perspective ? '2D' : '3D'}</span></button>
        <div className="himmih-glass himmih-map-badge"><Layers3 size={14} /><span>Satellite</span></div>
      </div>

      <button
        onClick={handleRecenter}
        aria-label={t('pinsRecenter')}
        aria-pressed={followUser}
        className={`himmih-glass himmih-ctrl absolute bottom-8 right-3 md:right-4 w-12 h-12 flex items-center justify-center rounded-full ${followUser ? 'himmih-ctrl-on' : ''}`}
      >
        <LocateFixed size={20} />
      </button>

      {mapFailed && (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <p className="himmih-glass px-4 py-3 rounded-sm text-sm font-semibold text-white/80 text-center max-w-sm">
            {t('pinsMapUnavailable')}
          </p>
        </div>
      )}

      {/* No dark scrim while we're still waiting on a position — the spinning
          globe underneath is the point, not something to dim out. Once a pose
          exists the descent has started (or finished) and the same pill
          instead reports the pins fetch, where a scrim never applied before. */}
      {!mapFailed && !pose && session.status !== 'error' && (
        <div className="absolute inset-x-0 bottom-24 flex justify-center pointer-events-none">
          <div className="himmih-glass flex items-center gap-2 px-4 py-2.5 rounded-full">
            <Loader2 size={18} className="animate-spin" style={{ color: 'var(--himmih-accent)' }} />
            <span className="text-xs font-bold text-white/80">{t('pinsCapturingLocation')}</span>
          </div>
        </div>
      )}

      {!mapFailed && isLoading && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/40 pointer-events-none">
          <div className="himmih-glass flex items-center gap-2 px-4 py-2.5 rounded-full">
            <Loader2 size={18} className="animate-spin" style={{ color: 'var(--himmih-accent)' }} />
            <span className="text-xs font-bold text-white/80">{t('pinsCapturingLocation')}</span>
          </div>
        </div>
      )}

      {session.status === 'error' && (
        <div className="absolute bottom-24 left-4 right-4 flex justify-center pointer-events-none">
          <p className="himmih-glass px-4 py-2 rounded-xl text-sm font-semibold text-white/80">{t('pinsLocationError')}</p>
        </div>
      )}

      {selected && (
        <PinDetailSheet
          pin={selected}
          floating
          currentUserId={user?.id ?? null}
          isAdmin={profile?.role === 'admin'}
          onClose={() => setSelected(null)}
          onChanged={() => {
            refetchWorld();
            refetchNearby();
            queryClient.invalidateQueries({ queryKey: ['geo-pins-nearby'] });
          }}
        />
      )}
    </div>
  );
}
