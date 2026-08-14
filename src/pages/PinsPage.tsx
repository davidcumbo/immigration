import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, Radar as RadarIcon, PlusCircle, MapPinned, Map as MapIcon } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useSpatialSession, toDbTrackingMode } from '../spatial-engine';
import { CreatePinModal } from '../components/spatial/CreatePinModal';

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
    <div className="min-h-screen bg-background text-foreground px-1 py-4 sm:px-4 md:p-8">
      <div className="max-w-5xl mx-auto">
        <div className="hidden md:flex md:flex-row md:items-center justify-between gap-6 mb-12 py-8 border-b border-border">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
              <MapPinned size={32} className="text-accent" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-foreground mb-2">{t('pinsPageTitle')}</h1>
              <p className="text-muted-foreground text-sm font-semibold leading-relaxed">{t('pinsPageSubtitle')}</p>
            </div>
          </div>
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
