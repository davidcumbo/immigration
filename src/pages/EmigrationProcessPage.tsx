import React, { useEffect, useState } from 'react';
import {
  Check, ChevronRight, FileText, UserCheck, Plane, ShieldCheck,
  MapPin, Fingerprint, Search, BadgeCheck, Luggage, DoorOpen, Compass, ListChecks, Sparkles, Users,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { VISA_PROCESS_STAGES, visaProcessStageIndex } from '../lib/visaProcessStages';
import { useSectionScreen } from '../hooks/useSectionScreen';
import { PageHeader } from '../components/ui/PageHeader';
import { useScreenBack } from '../hooks/useGoBack';
import '../components/ui/listRows.css';
import './contentPages.css';

const STAGE_ICONS: Record<string, React.ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>> = {
  planning: MapPin,
  passport: FileText,
  gather_documents: FileText,
  apply_visa: ShieldCheck,
  interview_biometrics: Fingerprint,
  consular_review: Search,
  receive_visa: BadgeCheck,
  prepare_trip: Luggage,
  checkin_boarding: Plane,
  immigration_destination: UserCheck,
  country_entry: DoorOpen,
};

const STAGE_IDS = VISA_PROCESS_STAGES.map((stage) => stage.id);
type StageStatus = 'completed' | 'current' | 'upcoming';

/** A step's mark: a check once it is behind, its own symbol otherwise (blue from the step the member is at). */
function StepIcon({ stageId, status }: { stageId: string; status: StageStatus }) {
  const Icon = status === 'completed' ? Check : STAGE_ICONS[stageId];
  return <Icon className={status === 'upcoming' ? 'ui-list-icon' : 'ui-list-icon ui-list-icon--accent'} aria-hidden />;
}

/**
 * The roadmap as a list (the owner, 2026-11-01: "exactamente como está organizado as definições"): the steps
 * in groups — what is behind, where the member is, what comes next — each a row that opens the step's own
 * screen (?section=<step>), where its actions are rows of their own.
 */
export function EmigrationProcessPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [view, openView] = useSectionScreen(STAGE_IDS);
  const screenBack = useScreenBack();
  const [userId, setUserId] = useState<string | null>(null);
  const [currentStage, setCurrentStage] = useState<string | null>(null);
  const [savingStage, setSavingStage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user?.id ?? null;
      if (cancelled) return;
      setUserId(uid);
      if (!uid) return;
      const { data } = await supabase
        .from('journey_profiles')
        .select('current_stage')
        .eq('id', uid)
        .maybeSingle();
      if (!cancelled) setCurrentStage(data?.current_stage ?? null);
    })();
    return () => { cancelled = true; };
  }, []);

  // Unset / not-yet-started defaults to the first stage so the page never shows
  // an entirely neutral roadmap.
  const currentIndex = Math.max(0, visaProcessStageIndex(currentStage));

  const handleMarkCurrent = async (stageId: string) => {
    if (!userId) {
      navigate('/auth');
      return;
    }
    setSavingStage(stageId);
    const previous = currentStage;
    setCurrentStage(stageId);
    const { error } = await supabase
      .from('journey_profiles')
      .upsert({ id: userId, current_stage: stageId });
    if (error) setCurrentStage(previous);
    setSavingStage(null);
  };

  const steps = VISA_PROCESS_STAGES.map((stage, index) => ({
    stage,
    number: index + 1,
    status: (index < currentIndex ? 'completed' : index === currentIndex ? 'current' : 'upcoming') as StageStatus,
  }));
  const groups = [
    { id: 'completed', label: t('processStagesDone'), items: steps.filter((step) => step.status === 'completed') },
    { id: 'current', label: t('youAreHere'), items: steps.filter((step) => step.status === 'current') },
    { id: 'upcoming', label: t('processStagesNext'), items: steps.filter((step) => step.status === 'upcoming') },
  ].filter((group) => group.items.length > 0);
  const open = view ? steps.find((step) => step.stage.id === view) : undefined;

  return (
    <div className="ui-shell settings-shell pb-16">
      {open ? (
        <PageHeader showOnMobile onBack={() => screenBack(() => openView(null))} title={`${t('step')} ${open.number}`} />
      ) : (
        <PageHeader
          showOnMobile
          backTo="/"
          title={t('emigrationProcess')}
          right={(
            <button type="button" onClick={() => navigate('/my-journey?tab=relocation')} className="ui-control" aria-label={t('relocTab')}>
              <Compass size={18} aria-hidden="true" />
            </button>
          )}
        />
      )}

      {open ? (
        <div className="ui-list-page content-page">
          <section className="ui-card">
            <div className="ui-list-row">
              <StepIcon stageId={open.stage.id} status={open.status} />
              <span className="ui-list-main">
                <span className="ui-list-title">{t(open.stage.titleKey)}</span>
                <span className="ui-list-desc">{t(open.stage.descKey)}</span>
              </span>
            </div>
          </section>
          <section>
            <nav className="ui-card" aria-label={t('step')}>
              <StepLink icon={ListChecks} label={t('viewChecklist')} onClick={() => navigate(`/my-journey?tab=${open.stage.journeyTab}`)} />
              <StepLink icon={Users} label={t('findSpecialists')} onClick={() => navigate('/specialists')} />
              {open.status !== 'current' && (
                <StepLink icon={Check} label={t('markAsCurrentStage')} disabled={savingStage === open.stage.id} onClick={() => void handleMarkCurrent(open.stage.id)} />
              )}
            </nav>
          </section>
        </div>
      ) : (
        <div className="ui-list-page content-page">
          <p className="content-intro">{t('roadmapRelocation')}</p>
          {groups.map((group) => (
            <section key={group.id}>
              <h2 className="ui-list-heading">{group.label}</h2>
              <nav className="ui-card" aria-label={group.label}>
                {group.items.map(({ stage, number, status }) => (
                  <button key={stage.id} type="button" className="ui-list-row" onClick={() => openView(stage.id)} aria-current={status === 'current' ? 'step' : undefined}>
                    <StepIcon stageId={stage.id} status={status} />
                    <span className="ui-list-main">
                      <span className="ui-list-title content-clamp-2">{t(stage.titleKey)}</span>
                      <span className="ui-list-desc">{t('step')} {number}</span>
                    </span>
                    <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                  </button>
                ))}
              </nav>
            </section>
          ))}

          <section>
            <h2 className="ui-list-heading">{t('needPersonalizedRoadmap')}</h2>
            <nav className="ui-card" aria-label={t('needPersonalizedRoadmap')}>
              <button type="button" className="ui-list-row" onClick={() => navigate('/my-journey')}>
                <Sparkles className="ui-list-icon" aria-hidden />
                <span className="ui-list-main">
                  <span className="ui-list-title">{t('generateMyPlan')}</span>
                  <span className="ui-list-desc">{t('aiRoadmapDesc')}</span>
                </span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            </nav>
          </section>
        </div>
      )}
    </div>
  );
}

function StepLink({ icon: Icon, label, onClick, disabled }: {
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" className="ui-list-row" onClick={onClick} disabled={disabled}>
      <Icon className="ui-list-icon" aria-hidden />
      <span className="ui-list-main ui-list-title">{label}</span>
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}
