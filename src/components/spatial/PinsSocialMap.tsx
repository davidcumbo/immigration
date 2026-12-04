import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Palette, PenLine, Plane } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { getWorldPins, MAP_PIN_RADIUS_METERS, getNearbyPins, nearbyPinsQueryKey } from '../../lib/geoPinsClient';
import {
  ensureOwnPinMapAvatar,
  getOwnPinMapAvatar,
  getPinMapAvatars,
  pinMapAvatarsQueryKey,
  upsertOwnAvatarPosition,
} from '../../lib/pinMapAvatarsClient';
import { socialQueryOptions } from '../../lib/queryOptions';
import { nearestTransportHub } from '../../lib/transportProximity';
import { openSafeExternalUrl } from '../../lib/openSafeExternalUrl';
import { safeExternalHref } from '../../lib/safeUrl';
import type { MapBounds, PinAvatarIcon, PinMapAvatar } from '../../types/pinMapAvatar';
import type { NearbyGeoPin } from '../../types/geoPin';
import type { TransportHub } from '../../data/transportHubs';
import { MapEngine, type MapEngineHandle } from './MapEngine';
import { attachPinLayer, type PinGlLayerHandle } from './pinGlLayer';
import { attachAvatarLayer, type AvatarMarkerLayerHandle } from './avatarMarkerLayer';
import { attachTransportHubsLayer, type TransportHubsLayerHandle } from './transportHubsLayer';
import { AvatarStyleEditor } from './AvatarStyleEditor';
import { AvatarWalkStick, type WalkVector } from './AvatarWalkStick';
import { PinDetailSheet } from './PinDetailSheet';
import './spatial.css';

function hubMapHref(hub: TransportHub): string {
  return `https://www.openstreetmap.org/?mlat=${hub.latitude}&mlon=${hub.longitude}#map=15/${hub.latitude}/${hub.longitude}`;
}

const LISBON: [number, number] = [-9.1393, 38.7223];
const START_ZOOM = 15.5;
const START_PITCH = 58;
const START_BEARING = -18;
const FOCUS_ZOOM = 18.6;
const FOCUS_PITCH = 62;
/** Street-level chase on real MapTiler hybrid satellite (roofs + streets from photo). */
const STREET_ZOOM = 18.9;
const STREET_PITCH = 72;
/** Soft chase distance behind the avatar (metres) — third-person street roam. */
const CHASE_BACK_M = 22;
/** Human walk ~1.4 m/s; stick full throw reaches a light jog for freer streets. */
const WALK_SPEED_MS = 2.1;
const METERS_PER_DEG_LAT = 111_320;
/** Poll only while the map is open — comments/bubbles, not continuous tracking. */
const AVATAR_POLL_MS = 12_000;

/**
 * Fullscreen 3D social map on /pins: avatars, pin markers, transport hubs,
 * and speech bubbles from the pin comment/message system. No globe, no GPS loop.
 */
export function PinsSocialMap({ onWrite }: { onWrite: () => void }) {
  const { t } = useLanguage();
  const { user, profile } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  const engineRef = useRef<MapEngineHandle>(null);
  const pinLayerRef = useRef<PinGlLayerHandle | null>(null);
  const avatarLayerRef = useRef<AvatarMarkerLayerHandle | null>(null);
  const transportLayerRef = useRef<TransportHubsLayerHandle | null>(null);
  const pinsRef = useRef<NearbyGeoPin[]>([]);
  const ownPosRef = useRef<{ lat: number; lng: number } | null>(null);
  const walkRef = useRef<WalkVector>({ x: 0, y: 0, magnitude: 0 });
  const walkRafRef = useRef(0);
  const moveTimerRef = useRef(0);
  const onMapClickRef = useRef<(lng: number, lat: number) => void>(() => undefined);
  const onSelfMovedRef = useRef<(lng: number, lat: number) => void>(() => undefined);
  const focusAvatarRef = useRef<(userId: string, lng: number, lat: number) => void>(() => undefined);

  const [mapReady, setMapReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [bounds, setBounds] = useState<MapBounds | null>(null);
  const [selectedPin, setSelectedPin] = useState<NearbyGeoPin | null>(null);
  const [styleOpen, setStyleOpen] = useState(false);
  const [ownStyle, setOwnStyle] = useState<{ color: string; icon: PinAvatarIcon }>({
    color: '#1d9bf0',
    icon: 'user',
  });
  const [ownPos, setOwnPos] = useState<{ lat: number; lng: number } | null>(null);
  ownPosRef.current = ownPos;

  const easeCamera = useCallback((lng: number, lat: number, zoom = START_ZOOM) => {
    engineRef.current?.easeTo({
      center: [lng, lat],
      zoom,
      pitch: START_PITCH,
      bearing: START_BEARING,
      durationMs: 700,
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await ensureOwnPinMapAvatar();
        const own = await getOwnPinMapAvatar();
        if (cancelled || !own) return;
        setOwnStyle({ color: own.color, icon: own.icon });
        setOwnPos({ lat: own.latitude, lng: own.longitude });
        if (!own.placed) {
          // One-shot browser location to seed the first place — never watched.
          if (!navigator.geolocation) return;
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              if (cancelled) return;
              const lat = pos.coords.latitude;
              const lng = pos.coords.longitude;
              setOwnPos({ lat, lng });
              void upsertOwnAvatarPosition(lat, lng).then(() => {
                easeCamera(lng, lat);
                void queryClient.invalidateQueries({ queryKey: ['pin-map-avatars'] });
              }).catch(() => undefined);
            },
            () => undefined,
            { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
          );
        } else {
          easeCamera(own.longitude, own.latitude);
        }
      } catch {
        // Map still opens; avatar row may appear on next poll after ensure.
      }
    })();
    return () => { cancelled = true; };
  }, [easeCamera, queryClient]);

  const { data: worldPins = [] } = useQuery({
    ...socialQueryOptions(),
    queryKey: ['geo-pins-world'],
    queryFn: getWorldPins,
  });

  const nearbyKey = ownPos
    ? nearbyPinsQueryKey(ownPos.lat, ownPos.lng, MAP_PIN_RADIUS_METERS)
    : (['geo-pins-nearby', 0, 0, MAP_PIN_RADIUS_METERS] as const);
  const { data: nearbyPins = [] } = useQuery({
    ...socialQueryOptions(),
    queryKey: nearbyKey,
    queryFn: () => getNearbyPins(ownPos!.lat, ownPos!.lng, MAP_PIN_RADIUS_METERS),
    enabled: !!ownPos,
  });

  const pins = React.useMemo(() => {
    const enriched = new Map(nearbyPins.map((pin) => [pin.id, pin]));
    return worldPins.map((pin) => enriched.get(pin.id) ?? pin);
  }, [worldPins, nearbyPins]);
  pinsRef.current = pins;

  const avatarBounds = bounds ?? {
    west: LISBON[0] - 0.35,
    south: LISBON[1] - 0.25,
    east: LISBON[0] + 0.35,
    north: LISBON[1] + 0.25,
  };

  const { data: avatars = [], refetch: refetchAvatars } = useQuery({
    ...socialQueryOptions(),
    queryKey: pinMapAvatarsQueryKey(avatarBounds),
    queryFn: () => getPinMapAvatars(avatarBounds),
    refetchInterval: AVATAR_POLL_MS,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    if (mapReady) pinLayerRef.current?.setPins(pins);
  }, [pins, mapReady]);

  useEffect(() => {
    if (mapReady) avatarLayerRef.current?.setAvatars(avatars, user?.id ?? null);
  }, [avatars, mapReady, user?.id]);

  const onSelfMoved = useCallback((lng: number, lat: number) => {
    setOwnPos({ lat, lng });
    window.clearTimeout(moveTimerRef.current);
    moveTimerRef.current = window.setTimeout(() => {
      void upsertOwnAvatarPosition(lat, lng)
        .then(() => refetchAvatars())
        .catch((err: unknown) => {
          addToast(err instanceof Error ? err.message : t('somethingWentWrong'), 'error');
        });
    }, 280);
  }, [addToast, refetchAvatars, t]);

  const onMapClick = useCallback((lng: number, lat: number) => {
    // Tap-to-place / teleport self without GPS.
    onSelfMoved(lng, lat);
    avatarLayerRef.current?.moveSelf(lng, lat);
    avatarLayerRef.current?.setAvatars(
      mergeSelfPosition(avatars, user?.id ?? null, lat, lng, ownStyle),
      user?.id ?? null,
    );
  }, [avatars, onSelfMoved, ownStyle, user?.id]);

  const focusAvatar = useCallback((userId: string, lng: number, lat: number) => {
    engineRef.current?.easeTo({
      center: [lng, lat],
      zoom: FOCUS_ZOOM,
      pitch: FOCUS_PITCH,
      bearing: START_BEARING,
      durationMs: 900,
    });
    if (userId === user?.id) setStyleOpen(true);
  }, [user?.id]);

  onMapClickRef.current = onMapClick;
  onSelfMovedRef.current = onSelfMoved;
  focusAvatarRef.current = focusAvatar;

  // Street roam on MapTiler hybrid: real satellite streets/roofs + terrain.
  // Grey vector extrusions stay off so the photo is the city (Google-like
  // photoreal mesh would need a billed Map Tiles API key).
  useEffect(() => {
    let last = performance.now();
    let chaseBearing = START_BEARING;

    const tick = (now: number) => {
      walkRafRef.current = window.requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const stick = walkRef.current;
      if (stick.magnitude <= 0) {
        avatarLayerRef.current?.setWalking(false);
        return;
      }
      const pos = ownPosRef.current;
      if (!pos) return;

      const map = engineRef.current?.getMap();
      if (!map) return;

      const bearingRad = (chaseBearing * Math.PI) / 180;
      // Stick relative to chase camera: forward = into the street ahead.
      const east = stick.x * Math.cos(bearingRad) + stick.y * Math.sin(bearingRad);
      const north = -stick.x * Math.sin(bearingRad) + stick.y * Math.cos(bearingRad);
      const speed = WALK_SPEED_MS * stick.magnitude;
      const dEast = east * speed * dt;
      const dNorth = north * speed * dt;
      const cosLat = Math.max(0.2, Math.cos((pos.lat * Math.PI) / 180));
      const nextLat = pos.lat + dNorth / METERS_PER_DEG_LAT;
      const nextLng = pos.lng + dEast / (METERS_PER_DEG_LAT * cosLat);

      // World heading (MapLibre: 0 = north, clockwise) — camera turns to follow.
      const targetBearing = (Math.atan2(east, north) * 180) / Math.PI;
      const turn = ((targetBearing - chaseBearing + 540) % 360) - 180;
      chaseBearing += turn * Math.min(1, dt * 4.5);

      const backEast = -Math.sin((chaseBearing * Math.PI) / 180) * CHASE_BACK_M;
      const backNorth = -Math.cos((chaseBearing * Math.PI) / 180) * CHASE_BACK_M;
      const camLat = nextLat + backNorth / METERS_PER_DEG_LAT;
      const camLng = nextLng + backEast / (METERS_PER_DEG_LAT * cosLat);

      // Chase cam faces walk direction → avatar faces "up" on screen.
      avatarLayerRef.current?.moveSelf(nextLng, nextLat);
      avatarLayerRef.current?.setWalking(true, 0);
      onSelfMovedRef.current(nextLng, nextLat);
      map.jumpTo({
        center: [camLng, camLat],
        zoom: STREET_ZOOM,
        pitch: STREET_PITCH,
        bearing: chaseBearing,
      });
    };

    walkRafRef.current = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(walkRafRef.current);
  }, []);

  useEffect(() => () => {
    window.clearTimeout(moveTimerRef.current);
    window.cancelAnimationFrame(walkRafRef.current);
    pinLayerRef.current?.destroy();
    avatarLayerRef.current?.destroy();
    transportLayerRef.current?.destroy();
  }, []);

  const nearbyHub = ownPos ? nearestTransportHub(ownPos.lat, ownPos.lng) : null;
  const travelHref = nearbyHub ? hubMapHref(nearbyHub) : null;

  return (
    <div className="himmih-social-map absolute inset-0 overflow-hidden bg-black">
      <MapEngine
        ref={engineRef}
        className="absolute inset-0 himmih-map"
        controls={false}
        center={ownPos ? [ownPos.lng, ownPos.lat] : LISBON}
        zoom={START_ZOOM}
        pitch={START_PITCH}
        bearing={START_BEARING}
        buildingExtrusion={false}
        onFatalError={() => setMapFailed(true)}
        onReady={(map) => {
          pinLayerRef.current = attachPinLayer(map, (pinId) => {
            const pin = pinsRef.current.find((p) => p.id === pinId);
            if (pin) setSelectedPin(pin);
          });
          avatarLayerRef.current = attachAvatarLayer(map, {
            onSelect: (userId, lng, lat) => focusAvatarRef.current(userId, lng, lat),
            onSelfMoved: (lng, lat) => onSelfMovedRef.current(lng, lat),
          });
          transportLayerRef.current = attachTransportHubsLayer(map);

          const publishBounds = () => {
            const b = map.getBounds();
            setBounds({
              west: b.getWest(),
              south: b.getSouth(),
              east: b.getEast(),
              north: b.getNorth(),
            });
          };
          publishBounds();
          map.on('moveend', publishBounds);
          map.on('click', (event) => {
            // Ignore clicks that already hit a pin/transport layer marker.
            const hits = map.queryRenderedFeatures(event.point);
            if (hits.some((f) => typeof f.layer?.id === 'string' && (
              f.layer.id.includes('pin') || f.layer.id.includes('transport')
            ))) return;
            onMapClickRef.current(event.lngLat.lng, event.lngLat.lat);
          });

          setMapReady(true);
        }}
      />

      <div className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-10 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setStyleOpen(true)}
          className="himmih-glass himmih-ctrl flex items-center gap-2 rounded-full px-3 py-2 text-xs font-bold text-white"
        >
          <Palette size={15} />
          {t('pinsAvatarStyle')}
        </button>
        {nearbyHub && travelHref && (
          <a
            href={safeExternalHref(travelHref)}
            target="_blank"
            rel="noopener noreferrer"
            className="himmih-glass himmih-ctrl flex max-w-[12rem] items-center gap-2 rounded-full px-3 py-2 text-xs font-bold text-white"
            onClick={(event) => { if (openSafeExternalUrl(travelHref)) event.preventDefault(); }}
          >
            <Plane size={15} style={{ color: 'var(--himmih-accent)' }} />
            <span className="truncate">{t('pinsTravelNear')} {nearbyHub.name}</span>
          </a>
        )}
      </div>

      <div
        data-guide="pins-tools"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-3 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      >
        <div className="pointer-events-auto shrink-0">
          <AvatarWalkStick
            label={t('pinsWalkStick')}
            onVector={(vector) => { walkRef.current = vector; }}
          />
        </div>
        <button
          type="button"
          onClick={onWrite}
          className="himmih-glass himmih-ctrl pointer-events-auto mb-6 flex min-w-[10rem] items-center justify-center gap-2 rounded-full bg-accent px-6 py-3.5 text-sm font-black text-black"
        >
          <PenLine size={18} strokeWidth={2.6} />
          {t('pinsWrite')}
        </button>
        <div className="w-[7.375rem] shrink-0" aria-hidden />
      </div>

      {mapFailed && (
        <div className="absolute inset-0 flex items-center justify-center p-4">
          <p className="himmih-glass rounded-sm px-3 py-2 text-center text-sm font-semibold text-white/80">
            {t('pinsMapUnavailable')}
          </p>
        </div>
      )}

      {!mapFailed && !mapReady && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="himmih-glass flex items-center gap-2 rounded-full px-3 py-2">
            <Loader2 size={16} className="animate-spin" style={{ color: 'var(--himmih-accent)' }} />
            <span className="text-xs font-bold text-white/80">{t('pinsCapturingLocation')}</span>
          </div>
        </div>
      )}

      {styleOpen && (
        <AvatarStyleEditor
          color={ownStyle.color}
          icon={ownStyle.icon}
          onClose={() => setStyleOpen(false)}
          onSaved={(next) => {
            setOwnStyle(next);
            void refetchAvatars();
          }}
        />
      )}

      {selectedPin && (
        <PinDetailSheet
          pin={selectedPin}
          floating
          currentUserId={user?.id ?? null}
          isAdmin={profile?.role === 'admin'}
          onClose={() => setSelectedPin(null)}
          onChanged={() => {
            void queryClient.invalidateQueries({ queryKey: ['geo-pins-world'] });
            void queryClient.invalidateQueries({ queryKey: ['geo-pins-nearby'] });
            void refetchAvatars();
          }}
        />
      )}
    </div>
  );
}

function mergeSelfPosition(
  avatars: PinMapAvatar[],
  selfId: string | null,
  lat: number,
  lng: number,
  style: { color: string; icon: PinAvatarIcon },
): PinMapAvatar[] {
  if (!selfId) return avatars;
  const others = avatars.filter((a) => a.user_id !== selfId);
  const self = avatars.find((a) => a.user_id === selfId);
  return [
    ...others,
    {
      user_id: selfId,
      latitude: lat,
      longitude: lng,
      color: style.color,
      icon: style.icon,
      placed: true,
      updated_at: new Date().toISOString(),
      author_name: self?.author_name ?? null,
      author_username: self?.author_username ?? null,
      author_avatar_url: self?.author_avatar_url ?? null,
      bubble_text: self?.bubble_text ?? null,
      bubble_pin_id: self?.bubble_pin_id ?? null,
    },
  ];
}
