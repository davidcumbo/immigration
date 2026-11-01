import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Compass } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useSpatialSession } from '../../spatial-engine';
import { bearingDegrees } from '../../spatial-engine/geoMath';
import { getNearbyPins, nearbyPinsQueryKey } from '../../lib/geoPinsClient';
import { socialQueryOptions } from '../../lib/queryOptions';
import { PageHeader } from '../ui/PageHeader';
import { Skeleton } from '../ui/Skeleton';
import { UiEmptyState } from '../ui/Surface';
import '../../pages/screenLists.css';
import { PinRow } from './PinCard';
import { PinDetailSheet } from './PinDetailSheet';
import type { NearbyGeoPin } from '../../types/geoPin';

const RADAR_RADIUS_METERS = 50;

export function PinRadarView() {
  const { t } = useLanguage();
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
    <div className="ui-page min-h-screen bg-background text-foreground pb-20">
      <div className="ui-shell settings-shell screen-list">
        <PageHeader showOnMobile backTo="/pins" title={t('pinsNearYou')} />
        <p className="mb-4 text-sm font-semibold text-muted-foreground">{t('pinsRadiusLabel')}</p>

        {session.status === 'error' ? (
          <section className="ui-card ui-card--padded" role="alert">
            <p className="text-sm font-semibold text-error">{t('pinsLocationError')}</p>
          </section>
        ) : !pose ? (
          <section className="ui-card ui-card--padded" aria-busy="true">
            <p className="mb-3 text-sm font-semibold text-muted-foreground">{t('pinsCapturingLocation')}</p>
            <Skeleton className="h-4 w-3/4" />
          </section>
        ) : (
          <>
            <div className="ui-card relative mx-auto aspect-square max-w-sm">
              <div className="absolute inset-4 rounded-full border border-border" />
              <div className="absolute inset-[28%] rounded-full border border-border" />
              <div className="absolute top-1/2 left-1/2 w-2 h-2 -translate-x-1/2 -translate-y-1/2 bg-accent rounded-full" />
              <Compass size={14} className="absolute top-2 left-1/2 -translate-x-1/2 text-muted-foreground" />
              {points.map(({ pin, x, y }) => (
                <button
                  key={pin.id}
                  type="button"
                  onClick={() => setSelected(pin)}
                  style={{ left: `${x}%`, top: `${y}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 bg-accent rounded-full hover:scale-125 transition-transform"
                  title={pin.title}
                  aria-label={pin.title}
                />
              ))}
            </div>

            {isLoading ? (
              <div className="ui-card" aria-busy="true">
                {[1, 2, 3].map((row) => (
                  <div key={row} className="ui-list-row">
                    <span className="ui-list-main"><Skeleton className="h-4 w-4/5" /><Skeleton className="h-3 w-1/2" /></span>
                    <Skeleton className="h-4 w-10" />
                  </div>
                ))}
              </div>
            ) : pins.length === 0 ? (
              <UiEmptyState icon={<Compass size={26} />} title={t('pinsNoneNearby')} />
            ) : (
              <div className="ui-card">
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
