import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Palette, Plane, MapPinned } from 'lucide-react';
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
import { PinDetailSheet } from './PinDetailSheet';
import './spatial.css';

function hubMapHref(hub: TransportHub): string {
  return `https://www.openstreetmap.org/?mlat=${hub.latitude}&mlon=${hub.longitude}#map=15/${hub.latitude}/${hub.longitude}`;
}

const LISBON: [number, number] = [-9.1393, 38.7223];
const START_ZOOM = 12;
/** Poll only while the map is open — comments/bubbles, not continuous tracking. */
const AVATAR_POLL_MS = 12_000;

/**
 * Flat 2D social map embedded on /pins: avatars, pin markers, transport hubs,
 * and speech bubbles from the pin comment/message system. No globe, no GPS loop.
 */
export function PinsSocialMap() {
  const { t } = useLanguage();
  const { user, profile } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();

  const engineRef = useRef<MapEngineHandle>(null);
  const pinLayerRef = useRef<PinGlLayerHandle | null>(null);
  const avatarLayerRef = useRef<AvatarMarkerLayerHandle | null>(null);
  const transportLayerRef = useRef<TransportHubsLayerHandle | null>(null);
  const pinsRef = useRef<NearbyGeoPin[]>([]);
  const moveTimerRef = useRef(0);
  const onMapClickRef = useRef<(lng: number, lat: number) => void>(() => undefined);
  const onSelfMovedRef = useRef<(lng: number, lat: number) => void>(() => undefined);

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
                engineRef.current?.easeTo({ center: [lng, lat], zoom: START_ZOOM, pitch: 0, bearing: 0 });
                void queryClient.invalidateQueries({ queryKey: ['pin-map-avatars'] });
              }).catch(() => undefined);
            },
            () => undefined,
            { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
          );
        } else {
          engineRef.current?.easeTo({
            center: [own.longitude, own.latitude],
            zoom: START_ZOOM,
            pitch: 0,
            bearing: 0,
          });
        }
      } catch {
        // Map still opens; avatar row may appear on next poll after ensure.
      }
    })();
    return () => { cancelled = true; };
  }, [queryClient]);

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
    // Tap-to-place / move self without GPS.
    onSelfMoved(lng, lat);
    avatarLayerRef.current?.setAvatars(
      mergeSelfPosition(avatars, user?.id ?? null, lat, lng, ownStyle),
      user?.id ?? null,
    );
  }, [avatars, onSelfMoved, ownStyle, user?.id]);

  onMapClickRef.current = onMapClick;
  onSelfMovedRef.current = onSelfMoved;

  useEffect(() => () => {
    window.clearTimeout(moveTimerRef.current);
    pinLayerRef.current?.destroy();
    avatarLayerRef.current?.destroy();
    transportLayerRef.current?.destroy();
  }, []);

  const nearbyHub = ownPos ? nearestTransportHub(ownPos.lat, ownPos.lng) : null;
  const travelHref = nearbyHub ? hubMapHref(nearbyHub) : null;

  return (
    <div className="himmih-social-map relative h-[min(68vh,32rem)] w-full overflow-hidden rounded-sm border border-border bg-black">
      <MapEngine
        ref={engineRef}
        className="absolute inset-0 himmih-map"
        lightweight
        controls={false}
        center={ownPos ? [ownPos.lng, ownPos.lat] : LISBON}
        zoom={START_ZOOM}
        pitch={0}
        bearing={0}
        onFatalError={() => setMapFailed(true)}
        onReady={(map) => {
          pinLayerRef.current = attachPinLayer(map, (pinId) => {
            const pin = pinsRef.current.find((p) => p.id === pinId);
            if (pin) setSelectedPin(pin);
          });
          avatarLayerRef.current = attachAvatarLayer(map, {
            onSelect: (userId) => {
              if (userId === user?.id) setStyleOpen(true);
            },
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

      <div className="pointer-events-none absolute left-2 top-2 z-10 flex flex-col gap-2">
        <div className="himmih-glass pointer-events-none flex items-center gap-2 rounded-sm px-2.5 py-1.5 text-[11px] font-bold text-white/85">
          <MapPinned size={14} style={{ color: 'var(--himmih-accent)' }} />
          {t('pinsSocialMapHint')}
        </div>
      </div>

      <div className="absolute bottom-2 left-2 z-10 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setStyleOpen(true)}
          className="himmih-glass himmih-ctrl flex items-center gap-2 rounded-sm px-3 py-2 text-xs font-bold text-white"
        >
          <Palette size={15} />
          {t('pinsAvatarStyle')}
        </button>
        {nearbyHub && travelHref && (
          <a
            href={safeExternalHref(travelHref)}
            target="_blank"
            rel="noopener noreferrer"
            className="himmih-glass himmih-ctrl flex items-center gap-2 rounded-sm px-3 py-2 text-xs font-bold text-white"
            onClick={(event) => { if (openSafeExternalUrl(travelHref)) event.preventDefault(); }}
          >
            <Plane size={15} style={{ color: 'var(--himmih-accent)' }} />
            {t('pinsTravelNear')} {nearbyHub.name}
          </a>
        )}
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
