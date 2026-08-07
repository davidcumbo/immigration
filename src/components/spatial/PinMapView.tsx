import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2, LocateFixed } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useSpatialSession } from '../../spatial-engine';
import { getNearbyPins, nearbyPinsQueryKey } from '../../lib/geoPinsClient';
import { PinDetailSheet } from './PinDetailSheet';
import type { NearbyGeoPin } from '../../types/geoPin';
import { MapEngine, type MapEngineHandle } from './MapEngine';
import { attachPinLayer, type PinGlLayerHandle } from './pinGlLayer';
import './spatial.css';

const LISBON_FALLBACK: [number, number] = [-9.1393, 38.7223];

/**
 * Full-screen 3D map for IMMIH Pins — MapEngine (terrain/buildings/sky) with
 * geo_pins layered on via pinGlLayer.ts. This view owns the data (fetch +
 * selection); all map rendering lives in the two reusable modules so a future
 * module (Stories/Events/Journeys) can mount MapEngine and attach its own
 * layer the same way, without touching this file.
 */
export function PinMapView() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const session = useSpatialSession();
  const queryClient = useQueryClient();

  const engineRef = useRef<MapEngineHandle>(null);
  const layerRef = useRef<PinGlLayerHandle | null>(null);
  const [followUser, setFollowUser] = useState(true);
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

  useEffect(() => { layerRef.current?.setPins(pins); }, [pins]);

  const handleRecenter = () => {
    if (!pose) return;
    setFollowUser(true);
    engineRef.current?.easeTo({ center: [pose.longitude, pose.latitude], zoom: 16, pitch: 60, bearing: -20 });
  };

  return (
    <div className="fixed inset-0 z-[60] bg-background text-foreground">
      <MapEngine
        ref={engineRef}
        className="absolute inset-0"
        center={pose ? [pose.longitude, pose.latitude] : LISBON_FALLBACK}
        zoom={16}
        pitch={60}
        bearing={-20}
        dark
        userLocation={pose ? { lng: pose.longitude, lat: pose.latitude, accuracy: pose.accuracy } : null}
        followUser={followUser}
        onReady={(map) => {
          layerRef.current = attachPinLayer(map, (pinId) => {
            const pin = pins.find((p) => p.id === pinId);
            if (pin) setSelected(pin);
          });
          layerRef.current.setPins(pins);
          // A user drag/scroll/rotate is an explicit "let me look elsewhere" —
          // stop auto-recentring until they ask for it again (LocateFixed button).
          map.on('dragstart', () => setFollowUser(false));
        }}
      />

      {/* Floating glass header, over the map rather than pushing it down —
          this is what makes it read as a map product, not a boxed widget. */}
      <div className="absolute top-0 left-0 right-0 p-4 flex items-center gap-3 pointer-events-none">
        <button
          onClick={() => navigate('/pins')}
          className="immih-glass pointer-events-auto p-2.5 rounded-full text-foreground"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="immih-glass pointer-events-auto px-4 py-2 rounded-full">
          <p className="text-sm font-semibold text-foreground leading-tight">{t('pinsMap')}</p>
          <p className="text-xs font-bold text-muted-foreground leading-tight">{t('pinsRadiusLabel')}</p>
        </div>
      </div>

      <button
        onClick={handleRecenter}
        aria-label={t('pinsRecenter')}
        className={`immih-glass absolute bottom-8 right-4 p-3 rounded-full transition-colors ${followUser ? 'text-accent' : 'text-foreground'}`}
      >
        <LocateFixed size={20} />
      </button>

      {(!pose || isLoading) && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/70 pointer-events-none">
          <div className="immih-glass flex items-center gap-2 px-4 py-2.5 rounded-full">
            <Loader2 size={18} className="animate-spin text-accent" />
            <span className="text-xs font-bold text-muted-foreground">{t('pinsCapturingLocation')}</span>
          </div>
        </div>
      )}

      {session.status === 'error' && (
        <div className="absolute bottom-24 left-4 right-4 flex justify-center pointer-events-none">
          <p className="immih-glass px-4 py-2 rounded-sm text-sm font-semibold text-red-400">{t('pinsLocationError')}</p>
        </div>
      )}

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
