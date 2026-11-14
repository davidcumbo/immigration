import React, { Suspense, lazy, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useSpatialSession, toDbTrackingMode } from '../spatial-engine';
import { CreatePinModal } from '../components/spatial/CreatePinModal';
import { useGoBack } from '../hooks/useGoBack';
import '../components/spatial/spatial.css';

// MapLibre stays out of the main bundle; it loads with this page because the
// fullscreen 3D social map opens as soon as /pins mounts.
const PinsSocialMap = lazy(() =>
  import('../components/spatial/PinsSocialMap').then((m) => ({ default: m.PinsSocialMap })),
);

export function PinsPage() {
  const { t } = useLanguage();
  const goBack = useGoBack('/');
  const createSession = useSpatialSession();
  const [showCreate, setShowCreate] = useState(false);

  const openWrite = () => {
    // Synchronous call from this click handler — required for the iOS
    // orientation-permission prompt session.start() triggers.
    createSession.start();
    setShowCreate(true);
  };

  return (
    <div className="himmih-shell fixed inset-0 z-[60]" data-motion="off">
      <Suspense
        fallback={(
          <div className="flex h-full items-center justify-center bg-black">
            <Loader2 size={22} className="animate-spin" style={{ color: 'var(--himmih-accent)' }} />
          </div>
        )}
      >
        <PinsSocialMap onWrite={openWrite} />
      </Suspense>

      <button
        type="button"
        onClick={goBack}
        aria-label={t('back')}
        className="himmih-glass himmih-ctrl absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[70] flex h-11 w-11 items-center justify-center rounded-full"
      >
        <ArrowLeft size={18} />
      </button>

      {showCreate && (
        <CreatePinModal
          placedPose={createSession.pose}
          trackingMode={toDbTrackingMode(createSession.mode)}
          status={createSession.status}
          error={createSession.error}
          onClose={() => { setShowCreate(false); createSession.stop(); }}
        />
      )}
    </div>
  );
}
