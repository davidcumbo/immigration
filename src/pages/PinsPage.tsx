import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, ChevronRight, Radar as RadarIcon, PlusCircle, Map as MapIcon } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useSpatialSession, toDbTrackingMode } from '../spatial-engine';
import { CreatePinModal } from '../components/spatial/CreatePinModal';
import { PageHeader } from '../components/ui/PageHeader';
import '../components/ui/listRows.css';
import './screenLists.css';

/** One row of the list: icon, what it does, a line saying so, the chevron (the Settings row). */
function PinTool({ icon: Icon, title, desc, onClick }: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  title: string;
  desc: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="ui-list-row" onClick={onClick}>
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main">
        <span className="ui-list-title">{title}</span>
        <span className="ui-list-desc">{desc}</span>
      </span>
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}

/**
 * HIMMIH Pins as a list, as Settings is (the owner, 2026-11-01): how to see the notes left around you —
 * camera, radar, map — and how to leave one. Each row opens its own screen; leaving a note opens the
 * sheet that does it.
 */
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
    <div className="ui-page min-h-screen bg-background text-foreground pb-20">
      <div className="ui-shell settings-shell screen-list">
        <PageHeader showOnMobile backTo="/" title={t('pinsPageTitle')} />

        <div className="ui-list-page">
          <p className="text-sm font-semibold text-muted-foreground">{t('pinsPageSubtitle')}</p>

          <section>
            <h2 className="ui-list-heading">{t('hubYourTools')}</h2>
            <nav className="ui-card" aria-label={t('pinsPageTitle')} data-guide="pins-tools">
              <PinTool icon={Camera} title={t('pinsOpenCamera')} desc={t('pinsOpenCameraDesc')} onClick={() => navigate('/pins/camera')} />
              <PinTool icon={RadarIcon} title={t('pinsRadar')} desc={t('pinsRadarDesc')} onClick={() => navigate('/pins/radar')} />
              <PinTool icon={MapIcon} title={t('pinsMap')} desc={t('pinsMapDesc')} onClick={() => navigate('/pins/map')} />
              <PinTool icon={PlusCircle} title={t('pinsCreate')} desc={t('pinsCreateDesc')} onClick={openCreate} />
            </nav>
          </section>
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
