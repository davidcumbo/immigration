import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Compass, Radar as RadarIcon } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useSpatialSession } from '../../spatial-engine';
import { bearingDegrees } from '../../spatial-engine/geoMath';
import { getNearbyPins, nearbyPinsQueryKey } from '../../lib/geoPinsClient';
import { socialQueryOptions } from '../../lib/queryOptions';
import { PinRow } from './PinCard';
import { PinDetailSheet } from './PinDetailSheet';
import type { NearbyGeoPin } from '../../types/geoPin';

const RADAR_RADIUS_METERS = 50;

export function PinRadarView() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const session = useSpatialSession();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<NearbyGeoPin | null>(null);

  useEffect(() => {
    session.start();
    return () => session.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pose = session.pose;
  const queryKey = pose ? nearbyPinsQueryKey(pose.latitude, pose.longitude) : ['geo-pins-nearby', 0, 0, 50] as const;

  const { data: pins = [], isLoading, refetch } = useQuery({
    ...socialQueryOptions(),
    queryKey,
    queryFn: () => getNearbyPins(pose!.latitude, pose!.longitude),
    enabled: !!pose,
  });

  const points = useMemo(() => {
    if (!pose) return [];
    return pins.map((pin) => {
      const bearing = bearingDegrees(pose, pin);
      const radiusFraction = Math.min(pin.distance_meters / RADAR_RADIUS_METERS, 1);
      const angleRad = ((bearing - 90) * Math.PI) / 180;
      return {
        pin,
        x: 50 + radiusFraction * 42 * Math.cos(angleRad),
        y: 50 + radiusFraction * 42 * Math.sin(angleRad),
      };
    });
  }, [pins, pose]);

  return (
    <div className="min-h-screen bg-background text-foreground p-4 md:p-8">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center gap-4 mb-8 py-6 border-b border-border">
          <button onClick={() => navigate('/pins')} className="p-2 bg-surface border border-border rounded-sm text-foreground hover:border-accent/30 transition-all">
            <ArrowLeft size={16} />
          </button>
          <div className="w-12 h-12 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
            <RadarIcon size={22} className="text-accent" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-foreground mb-1">{t('pinsNearYou')}</h1>
            <p className="text-muted-foreground text-sm font-semibold">{t('pinsRadiusLabel')}</p>
          </div>
        </div>

        {session.status === 'error' ? (
          <div className="bg-surface border border-border rounded-sm p-8 text-center">
            <p className="text-sm font-semibold text-red-500">{t('pinsLocationError')}</p>
          </div>
        ) : !pose ? (
          <div className="bg-surface border border-border rounded-sm p-16 flex flex-col items-center justify-center gap-3">
            <Loader2 size={24} className="animate-spin text-accent" />
            <p className="text-xs font-bold text-muted-foreground">{t('pinsCapturingLocation')}</p>
          </div>
        ) : (
          <>
            <div className="relative bg-surface border border-border rounded-sm aspect-square max-w-sm mx-auto mb-8 overflow-hidden">
              <div className="absolute inset-4 rounded-full border border-border" />
              <div className="absolute inset-[28%] rounded-full border border-border" />
              <div className="absolute top-1/2 left-1/2 w-2 h-2 -translate-x-1/2 -translate-y-1/2 bg-accent rounded-full" />
              <Compass size={14} className="absolute top-2 left-1/2 -translate-x-1/2 text-muted-foreground" />
              {points.map(({ pin, x, y }) => (
                <button
                  key={pin.id}
                  onClick={() => setSelected(pin)}
                  style={{ left: `${x}%`, top: `${y}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 bg-accent rounded-full border border-accent-foreground/40 hover:scale-125 transition-transform"
                  title={pin.title}
                />
              ))}
            </div>

            {isLoading ? (
              <div className="flex justify-center py-8"><Loader2 size={20} className="animate-spin text-accent" /></div>
            ) : pins.length === 0 ? (
              <p className="text-center text-sm font-semibold text-muted-foreground py-8">{t('pinsNoneNearby')}</p>
            ) : (
              <div className="space-y-2">
                {pins.map((pin) => (
                  <PinRow key={pin.id} pin={pin} onOpen={() => setSelected(pin)} />
                ))}
              </div>
            )}
          </>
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
