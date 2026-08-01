import React, { useEffect, useState } from 'react';
import {
  CheckCircle, ArrowRight, FileText, UserCheck, Plane, Home, ShieldCheck,
  MapPin, Fingerprint, Search, BadgeCheck, Luggage, DoorOpen,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { VISA_PROCESS_STAGES, visaProcessStageIndex } from '../lib/visaProcessStages';

const STAGE_ICONS: Record<string, React.ComponentType<{ size?: number }>> = {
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

export function EmigrationProcessPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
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

  return (
    <div className="px-1 py-6 sm:p-6 md:p-10 pb-20 bg-background min-h-screen text-foreground">
      {/* Header - Styled like CommunityPage */}
      <div className="max-w-7xl mx-auto mb-12">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 py-8 border-b border-border">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-accent/10 rounded-sm flex items-center justify-center border border-accent/20">
              <Plane size={32} className="text-accent" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-foreground mb-2">
                {t('emigrationProcess')}
              </h1>
              <p className="text-muted-foreground text-sm font-semibold leading-relaxed">
                {t('roadmapRelocation')}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto">
        <div className="relative">
          {/* Vertical Line — always visible so the flow reads the same on mobile as on desktop. */}
          <div className="absolute left-8 top-0 bottom-0 w-0.5 bg-border" />

          <div className="space-y-12">
            {VISA_PROCESS_STAGES.map((stage, index) => {
              const status = index < currentIndex ? 'completed' : index === currentIndex ? 'current' : 'upcoming';
              const Icon = STAGE_ICONS[stage.id];
              return (
                <motion.div
                  key={stage.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.05 }}
                  className="relative flex flex-row gap-4 sm:gap-8"
                >
                  {/* Step Marker */}
                  <div className={cn(
                    "w-16 h-16 rounded-full flex items-center justify-center shrink-0 z-10 border",
                    status === 'completed' ? "bg-accent text-accent-foreground border-accent" :
                    status === 'current' ? "bg-accent/10 text-accent border-accent/20" : "bg-surface-2 text-muted-foreground border-border"
                  )}>
                    <Icon size={28} />
                  </div>

                  {/* Content Card */}
                  <div className={cn(
                    "flex-1 p-8 rounded-sm border transition-all",
                    status === 'current' ? "bg-surface-2 border-accent" : "bg-surface border-border"
                  )}>
                    <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-bold text-foreground">{t('step')} {index + 1}</span>
                        {status === 'completed' && <CheckCircle size={16} className="text-accent" />}
                      </div>
                      {status === 'current' && (
                        <span className="px-3 py-1 bg-accent/10 text-accent rounded-sm text-sm font-bold border border-accent/20 animate-pulse">
                          {t('youAreHere')}
                        </span>
                      )}
                    </div>
                    <h3 className="text-2xl font-bold mb-3">{t(stage.titleKey)}</h3>
                    <p className="text-muted-foreground leading-relaxed mb-8">{t(stage.descKey)}</p>

                    <div className="flex flex-wrap gap-3">
                      <button
                        onClick={() => navigate(`/my-journey?tab=${stage.journeyTab}`)}
                        className="px-6 py-2.5 bg-surface-2 border border-border rounded-sm text-xs font-bold hover:bg-border transition-colors"
                      >
                        {t('viewChecklist')}
                      </button>
                      <button
                        onClick={() => navigate('/specialists')}
                        className="px-6 py-2.5 bg-surface-2 border border-border rounded-sm text-xs font-bold hover:bg-border transition-colors"
                      >
                        {t('findSpecialists')}
                      </button>
                      {status !== 'current' && (
                        <button
                          onClick={() => handleMarkCurrent(stage.id)}
                          disabled={savingStage === stage.id}
                          className="px-6 py-2.5 bg-transparent border border-dashed border-border rounded-sm text-xs font-bold text-muted-foreground hover:text-foreground hover:border-accent/40 transition-colors disabled:opacity-50"
                        >
                          {t('markAsCurrentStage')}
                        </button>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>

        <div className="mt-20 p-10 bg-white text-black rounded-md flex flex-col md:flex-row items-center justify-between gap-10">
          <div>
            <h2 className="text-3xl font-bold mb-2">{t('needPersonalizedRoadmap')}</h2>
            <p className="font-medium opacity-80">{t('aiRoadmapDesc')}</p>
          </div>
          <button
            onClick={() => navigate('/my-journey')}
            className="px-10 py-5 bg-black text-white font-bold rounded-md hover:bg-black/90 transition-all flex items-center gap-3 group"
          >
            {t('generateMyPlan')} <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
          </button>
        </div>
      </div>
    </div>
  );
}

function cn(...inputs: any[]) {
  return inputs.filter(Boolean).join(' ');
}
