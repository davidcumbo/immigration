import React, { Suspense, lazy, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Radar as RadarIcon, PlusCircle, MapPinned, Map as MapIcon, Loader2 } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useSpatialSession, toDbTrackingMode } from '../spatial-engine';
import { CreatePinModal } from '../components/spatial/CreatePinModal';
import { PageHeader } from '../components/ui/PageHeader';

// MapLibre stays out of the main bundle; it loads with this page because the
// flat social map opens as soon as /pins mounts.
const PinsSocialMap = lazy(() =>
  import('../components/spatial/PinsSocialMap').then((m) => ({ default: m.PinsSocialMap })),
);

export function PinsPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const createSession = useSpatialSession();
  const [showCreate, setShowCreate] = useState(false);

  const openCreate = () => {
    // Synchronous call from this click handler — required for the iOS
    // orientation-permission prompt session.start() triggers.
    createSession.start();
    setShowCreate(true);
  };

  return (
    <div className="ui-page min-h-screen bg-background px-4 pb-20 text-foreground sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto">
        <PageHeader
          backTo="/"
          icon={<MapPinned className="text-accent shrink-0" size={28} />}
          title={t('pinsPageTitle')}
        />
        <p className="text-sm font-semibold text-muted-foreground mb-4">{t('pinsPageSubtitle')}</p>

        <div className="mb-6">
          <Suspense
            fallback={(
              <div className="flex h-[min(68vh,32rem)] items-center justify-center rounded-sm border border-border bg-surface">
                <Loader2 size={22} className="animate-spin text-accent" />
              </div>
            )}
          >
            <PinsSocialMap />
          </Suspense>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-1">
          <button
            onClick={() => navigate('/pins/camera')}
            className="group text-left bg-surface border border-border rounded-sm overflow-hidden hover:border-accent/30 transition-all p-8 flex flex-col"
          >
            <div className="w-12 h-12 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20 mb-4">
              <Camera size={22} className="text-accent" />
            </div>
            <h3 className="text-base font-semibold text-foreground mb-1">{t('pinsOpenCamera')}</h3>
            <p className="text-muted-foreground text-sm font-semibold">{t('pinsOpenCameraDesc')}</p>
          </button>

          <button
            onClick={() => navigate('/pins/radar')}
            className="group text-left bg-surface border border-border rounded-sm overflow-hidden hover:border-accent/30 transition-all p-8 flex flex-col"
          >
            <div className="w-12 h-12 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20 mb-4">
              <RadarIcon size={22} className="text-accent" />
            </div>
            <h3 className="text-base font-semibold text-foreground mb-1">{t('pinsRadar')}</h3>
            <p className="text-muted-foreground text-sm font-semibold">{t('pinsRadarDesc')}</p>
          </button>

          <button
            onClick={() => navigate('/pins/map')}
            className="group text-left bg-surface border border-border rounded-sm overflow-hidden hover:border-accent/30 transition-all p-8 flex flex-col"
          >
            <div className="w-12 h-12 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20 mb-4">
              <MapIcon size={22} className="text-accent" />
            </div>
            <h3 className="text-base font-semibold text-foreground mb-1">{t('pinsMap')}</h3>
            <p className="text-muted-foreground text-sm font-semibold">{t('pinsMapDesc')}</p>
          </button>

          <button
            onClick={openCreate}
            className="group text-left bg-surface border border-border rounded-sm overflow-hidden hover:border-accent/30 transition-all p-8 flex flex-col"
          >
            <div className="w-12 h-12 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20 mb-4">
              <PlusCircle size={22} className="text-accent" />
            </div>
            <h3 className="text-base font-semibold text-foreground mb-1">{t('pinsCreate')}</h3>
            <p className="text-muted-foreground text-sm font-semibold">{t('pinsCreateDesc')}</p>
          </button>
        </div>
      </div>

      {showCreate && (
        <CreatePinModal
          placedPose={createSession.pose}
          trackingMode={toDbTrackingMode(createSession.mode)}
          status={createSession.status}
          error={createSession.error}
          // This page started the session, so this page shuts it down.
          onClose={() => { setShowCreate(false); createSession.stop(); }}
        />
      )}
    </div>
  );
}
