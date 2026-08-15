import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Camera, Loader2, Maximize2, MapPin, List, Map as MapIcon } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useSpatialSession } from '../../spatial-engine';
import { canAutoStartCamera, canAutoStartLocation } from '../../spatial-engine/permissions';
import { projectToScreen } from '../../spatial-engine/geoMath';
import { getNearbyPins, nearbyPinsQueryKey, MAP_PIN_RADIUS_METERS } from '../../lib/geoPinsClient';
import { PIN_CATEGORY_ICON } from './PinCard';
import { PinDetailSheet } from './PinDetailSheet';
import { MapEngine, type MapEngineHandle } from './MapEngine';
import { attachPinLayer, type PinGlLayerHandle } from './pinGlLayer';
import { attachStoryLayer, type StoryMarkerLayerHandle } from './storyMarkerLayer';
import { getNearbyTurismoStories, nearbyTurismoStoriesQueryKey } from '../../lib/turismoStoriesClient';
import { pinCategoryDef, type NearbyGeoPin } from '../../types/geoPin';
import { cn } from '../../lib/utils';
import './spatial.css';

const PROJECTION_OPTS = { fovDegrees: 60, maxRenderDistance: 50 };
const LISBON_FALLBACK: [number, number] = [-9.1393, 38.7223];

/**
 * The HIMMIH Pins strip docked into the feed: a bounded slice of either the
 * map (default) or the live AR camera, swapped by the header toggle.
 *
 * The map leads because it is the mode that can actually show something to
 * everyone — it only needs a position, renders straight away, and never lights
 * up a camera indicator on a feed the user is just scrolling. The camera is the
 * opt-in mode behind the same permission gates PinCameraView uses: it silently
 * reopens when camera+location are already granted, and otherwise waits for one
 * explicit tap, since a system prompt firing unbidden on every feed load is a
 * worse first impression than a single tap.
 *
 * Either mode expands into its full-screen counterpart (PinMapView /
 * PinCameraView) via the expand button — no second permission gate there.
 */
export function PinCameraStrip() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const session = useSpatialSession();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const engineRef = useRef<MapEngineHandle>(null);
  const layerRef = useRef<PinGlLayerHandle | null>(null);
  const storyLayerRef = useRef<StoryMarkerLayerHandle | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [selected, setSelected] = useState<NearbyGeoPin | null>(null);
  const [checkedAutoStart, setCheckedAutoStart] = useState(false);
  // ON = map (default), OFF = camera — the toggle in the header swaps which
  // one renders inside this same bounded strip.
  const [mode, setMode] = useState<'camera' | 'map'>('map');
  const [mapReady, setMapReady] = useState(false);

  const pose = session.pose;
  // Wide radius even for the camera-mode projection below: projectToScreen's
  // own maxRenderDistance (50m, see PROJECTION_OPTS) already filters that
  // view back down to point-blank pins, so fetching the map's wider set here
  // costs nothing there and is what map mode actually needs to show anything.
  const queryKey = pose
    ? nearbyPinsQueryKey(pose.latitude, pose.longitude, MAP_PIN_RADIUS_METERS)
    : ['geo-pins-nearby', 0, 0, MAP_PIN_RADIUS_METERS] as const;
  const { data: pins = [] } = useQuery({
    queryKey,
    queryFn: () => getNearbyPins(pose!.latitude, pose!.longitude, MAP_PIN_RADIUS_METERS),
    enabled: !!pose,
    staleTime: 30000,
  });

  // Silent start: only when the browser already remembers the permissions this
  // mode actually needs — otherwise leave it gated behind the tap below. Map
  // mode asks a lower price (location only) than camera mode, so gating both on
  // the camera check would keep the default view pinned to its fallback city.
  useEffect(() => {
    let cancelled = false;
    if (session.status !== 'idle') return;
    const canStart = mode === 'map' ? canAutoStartLocation() : canAutoStartCamera();
    canStart.then((can) => {
      if (cancelled) return;
      setCheckedAutoStart(true);
      if (can) session.start();
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.status, mode]);

  const active = session.status === 'active';

  // Bind the live video feed once the session is active. WebXR has no
  // <video> (the browser composites its own passthrough), same as PinCameraView.
  // Gated on `mode` as well: now that the map is the default, opening a camera
  // stream nobody asked to see would put the recording indicator on every feed
  // — and the cleanup below stops the tracks the moment they switch back.
  useEffect(() => {
    if (mode !== 'camera' || !active || session.mode === 'WEBXR') return;
    let cancelled = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 360 } },
          audio: false,
        });
        if (cancelled) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err: any) {
        if (!cancelled) setCameraError(err?.name === 'NotAllowedError' ? t('cameraDenied') : t('cameraUnavailable'));
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    };
  }, [mode, active, session.mode, t]);

  const hasHeading = pose?.heading != null;

  // Throttled to the pose's own ~5x/second refresh — this is a small preview,
  // not the immersive view, so it doesn't need the rAF-driven imperative loop
  // PinCameraView uses to hit 60fps.
  const projectedPins = useMemo(() => {
    if (!pose || !hasHeading) return [];
    return pins
      .map((pin) => ({ pin, projection: projectToScreen(pose, pin, PROJECTION_OPTS) }))
      .filter((p) => p.projection.visible);
  }, [pins, pose, hasHeading]);

  // Turismo stories, shown as avatar pins alongside the HIMMIH Pins. Only
  // fetched in map mode — the camera overlay has no use for them.
  const { data: stories = [] } = useQuery({
    queryKey: pose
      ? nearbyTurismoStoriesQueryKey(pose.latitude, pose.longitude)
      : (['turismo-stories-nearby', 0, 0] as const),
    queryFn: () => getNearbyTurismoStories(pose!.latitude, pose!.longitude),
    enabled: !!pose && mode === 'map',
    staleTime: 60000,
  });

  // Keeps the layers' data current whenever a query refetches. `mapReady` is a
  // dependency rather than a guard because MapEngine invokes `onReady` from a
  // mount-only effect, so that callback's captured `pins`/`stories` never move
  // past their initial empty value — see the same note in PinMapView.
  useEffect(() => { if (mapReady) layerRef.current?.setPins(pins); }, [pins, mapReady]);
  useEffect(() => { if (mapReady) storyLayerRef.current?.setStories(stories); }, [stories, mapReady]);

  // Switching to the camera unmounts MapEngine, which disposes the map and
  // every layer on it. Without this reset the refs would still look attached,
  // and switching back would leave a fresh map with no pins and no stories.
  useEffect(() => {
    if (mode === 'map') return;
    setMapReady(false);
    layerRef.current = null;
    storyLayerRef.current = null;
  }, [mode]);

  const handleExpand = () => navigate(mode === 'camera' ? '/pins/camera' : '/pins/map');

  const toggleMode = () => {
    // Map mode also wants a real position to center on — same as PinMapView,
    // which starts the session unconditionally on mount for the same reason.
    if (session.status === 'idle') session.start();
    setMode((m) => (m === 'camera' ? 'map' : 'camera'));
  };

  return (
    <div className={cn('relative overflow-hidden border-b border-border w-full h-36 bg-black')}>
      {mode === 'camera' && active && session.mode !== 'WEBXR' && (
        <video ref={videoRef} playsInline muted autoPlay className="absolute inset-0 w-full h-full object-cover" />
      )}

      {mode === 'map' && (
        <MapEngine
          ref={engineRef}
          className="absolute inset-0 w-full h-full"
          center={pose ? [pose.longitude, pose.latitude] : LISBON_FALLBACK}
          // Wider than the full-screen view on purpose: this strip is only
          // ~9rem tall, so a street-level zoom fills it with rooftops and no
          // context. Pins stay legible because the GL layer clusters below
          // zoom 16 (pinGlLayer's clusterMaxZoom) into a tappable count bubble.
          zoom={13}
          pitch={0}
          bearing={0}
          // Flat satellite photo, no terrain/3D buildings — same light, clean
          // treatment as the full map's ground view, just without switching
          // to globe (this strip is always zoomed into one neighbourhood, so
          // a sphere would never be visible anyway).
          lightweight
          // The strip has its own expand button in the top-right corner, which
          // is exactly where MapLibre parks the zoom/compass stack.
          controls={false}
          userLocation={pose ? { lng: pose.longitude, lat: pose.latitude, accuracy: pose.accuracy } : null}
          followUser
          onReady={(map) => {
            layerRef.current = attachPinLayer(map, (pinId) => {
              const pin = pins.find((p) => p.id === pinId);
              if (pin) setSelected(pin);
            });
            storyLayerRef.current = attachStoryLayer(map, (storyId) => {
              navigate(`/turismo?post=${storyId}`);
            });
            setMapReady(true);
          }}
        />
      )}

      {/* Tap layer — expands to the full camera. Sits under the pin markers
          and header controls so those stay individually tappable. Map mode
          has no equivalent: the map itself must stay draggable/tappable for
          pan and pin selection, so it only expands via the explicit button. */}
      {mode === 'camera' && active && (
        <button
          onClick={handleExpand}
          aria-label={t('pinsOpenCamera')}
          className="absolute inset-0 w-full h-full"
        />
      )}

      {/* Pin markers, projected live onto this cropped view. In map mode the
          pins already render natively via the GL layer above. */}
      {mode === 'camera' && active && projectedPins.map(({ pin, projection }) => {
        const category = pinCategoryDef(pin.category);
        const Icon = PIN_CATEGORY_ICON[pin.category] ?? MapPin;
        return (
          <button
            key={pin.id}
            onClick={(e) => { e.stopPropagation(); setSelected(pin); }}
            style={{
              left: `${projection.x * 100}%`,
              top: `${projection.y * 100}%`,
              transform: `translate(-50%, -50%) scale(${projection.scale})`,
            }}
            className="absolute flex flex-col items-center gap-1 pointer-events-auto"
          >
            <span className={cn('w-10 h-10 rounded-full flex items-center justify-center border-2 border-white/80 shadow-lg', category.bg, category.fg)}>
              {pin.author_avatar_url
                ? <img src={pin.author_avatar_url} alt="" className="w-full h-full rounded-full object-cover" referrerPolicy="no-referrer" />
                : <Icon size={16} />}
            </span>
            <span className="himmih-chip text-[11px] font-bold text-white px-1.5 py-0.5 rounded-sm leading-none">
              {Math.round(pin.distance_meters)}m
            </span>
          </button>
        );
      })}

      {/* Header: ON/OFF switch (map when on, camera when off) + expand */}
      <div className="absolute top-4 left-4 right-4 flex items-center justify-between z-10">
        <button
          onClick={toggleMode}
          aria-pressed={mode === 'map'}
          aria-label={t('pinsMap')}
          className="himmih-glass pointer-events-auto flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-full"
        >
          <span className={cn(
            'relative w-11 h-6 rounded-full border border-white/20 transition-colors duration-200',
            mode === 'map' ? 'bg-accent' : 'bg-white/15'
          )}>
            <span className={cn(
              'absolute top-0.5 w-5 h-5 rounded-full bg-white shadow-md flex items-center justify-center transition-transform duration-200',
              mode === 'map' ? 'translate-x-[22px]' : 'translate-x-0.5'
            )}>
              {mode === 'map' ? <MapIcon size={11} className="text-accent" /> : <Camera size={11} className="text-zinc-500" />}
            </span>
          </span>
          <span className="text-xs font-bold text-white tracking-wide">
            {mode === 'map' ? 'ON' : 'OFF'}
          </span>
        </button>

        <button
          onClick={handleExpand}
          aria-label={mode === 'camera' ? t('pinsOpenCamera') : t('pinsMap')}
          className="himmih-glass pointer-events-auto w-10 h-10 flex items-center justify-center rounded-full text-white"
        >
          <Maximize2 size={16} />
        </button>
      </div>

      {/* No-heading fallback: pins exist but can't be placed on the feed —
          route to the list view instead of showing nothing. */}
      {mode === 'camera' && active && !hasHeading && pins.length > 0 && (
        <button
          onClick={(e) => { e.stopPropagation(); navigate('/pins/radar'); }}
          className="himmih-glass absolute bottom-4 left-4 z-10 flex items-center gap-2 px-3.5 py-2 rounded-full text-white"
        >
          <List size={14} />
          <span className="text-xs font-bold">{pins.length} {t('pinsNearby') || 'pins'}</span>
        </button>
      )}

      {/* Idle / starting / error states (camera mode only — map mode renders
          regardless, falling back to Lisbon until a real pose arrives). */}
      {mode === 'camera' && !active && (
        <div className="absolute inset-0 flex items-center justify-center p-3">
          {session.status === 'starting' || !checkedAutoStart ? (
            <Loader2 size={32} className="animate-spin" style={{ color: 'var(--himmih-accent)' }} />
          ) : (
            <button
              onClick={() => session.start()}
              className="flex items-center gap-2.5 px-7 py-4 bg-accent text-accent-foreground border border-accent font-semibold text-sm rounded-sm active:scale-95 transition-transform"
            >
              <Camera size={18} /> {t('pinsOpenCamera')}
            </button>
          )}
        </div>
      )}

      {mode === 'camera' && active && cameraError && (
        <div className="absolute inset-x-4 bottom-4 z-10 himmih-glass px-3.5 py-2.5 rounded-sm text-center">
          <p className="text-xs font-bold text-white/80">{cameraError}</p>
        </div>
      )}

      {selected && (
        <PinDetailSheet
          pin={selected}
          currentUserId={user?.id ?? null}
          isAdmin={profile?.role === 'admin'}
          onClose={() => setSelected(null)}
          onChanged={() => {}}
        />
      )}
    </div>
  );
}
