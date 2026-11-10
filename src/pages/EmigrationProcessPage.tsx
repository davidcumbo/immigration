import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  DoorOpen,
  FileText,
  Fingerprint,
  Luggage,
  MapPin,
  Plane,
  Search,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { useLanguage } from "../lib/LanguageContext";
import { supabase } from "../lib/supabase";
import {
  groupVisaProcessStagesByTab,
  visaProcessStageIndex,
  type JourneyTabId,
} from "../lib/visaProcessStages";
import { PageHeader } from "../components/ui/PageHeader";
import { ProcessStageRow, type StageStatus } from "../components/process/ProcessStageRow";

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

const TAB_LABEL_KEYS: Partial<Record<JourneyTabId, string>> = {
  planning: "planning",
  documents: "documents",
  prep: "prep",
  logistics: "logistics",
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
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const uid = session?.user?.id ?? null;
      if (cancelled) return;
      setUserId(uid);
      if (!uid) return;
      const { data } = await supabase
        .from("journey_profiles")
        .select("current_stage")
        .eq("id", uid)
        .maybeSingle();
      if (!cancelled) setCurrentStage(data?.current_stage ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const currentIndex = Math.max(0, visaProcessStageIndex(currentStage));
  const groups = useMemo(() => groupVisaProcessStagesByTab(), []);

  const handleMarkCurrent = async (stageId: string) => {
    if (!userId) {
      navigate("/auth");
      return;
    }
    setSavingStage(stageId);
    const previous = currentStage;
    setCurrentStage(stageId);
    const { error } = await supabase
      .from("journey_profiles")
      .upsert({ id: userId, current_stage: stageId });
    if (error) setCurrentStage(previous);
    setSavingStage(null);
  };

  const statusFor = (absoluteIndex: number): StageStatus =>
    absoluteIndex < currentIndex ? "completed" : absoluteIndex === currentIndex ? "current" : "upcoming";

  return (
    <div className="ui-page min-h-screen bg-background px-4 pb-20 text-foreground sm:px-6 lg:px-10">
      <div className="mx-auto max-w-7xl">
        <PageHeader
          backTo="/"
          title={t("emigrationProcess")}
          subtitle={t("roadmapRelocation")}
          right={
            <button
              type="button"
              onClick={() => navigate("/specialists")}
              className="hidden rounded-sm border border-border bg-surface-2 px-3 py-1.5 text-xs font-bold sm:inline-flex"
            >
              {t("findSpecialists")}
            </button>
          }
        />
      </div>

      <div className="mx-auto max-w-4xl">
        <div className="relative">
          <div className="absolute bottom-0 left-8 top-0 w-0.5 bg-border" />

          <div className="space-y-10">
            {groups.map((group) => {
              const tabLabelKey = TAB_LABEL_KEYS[group.journeyTab];
              return (
                <section key={`${group.journeyTab}-${group.stages[0].id}`} className="relative">
                  {group.stages.length > 1 && tabLabelKey ? (
                    <p className="mb-3 ml-20 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                      {t(tabLabelKey)}
                    </p>
                  ) : null}
                  <div className="space-y-0">
                    {group.stages.map((stage, localIdx) => {
                      const status = statusFor(stage.absoluteIndex);
                      const Icon = STAGE_ICONS[stage.id] || FileText;
                      const compact = group.stages.length > 1 && localIdx > 0;
                      return (
                        <ProcessStageRow
                          key={stage.id}
                          stage={stage}
                          stepNumber={stage.absoluteIndex + 1}
                          status={status}
                          icon={Icon}
                          title={t(stage.titleKey)}
                          description={t(stage.descKey)}
                          youAreHereLabel={t("youAreHere")}
                          stepLabel={t("step")}
                          markLabel={t("markAsCurrentStage")}
                          checklistLabel={t("viewChecklist")}
                          showChecklist={status === "current"}
                          showMark={Boolean(userId) && status === "upcoming"}
                          saving={savingStage === stage.id}
                          motionIndex={stage.absoluteIndex}
                          compact={compact}
                          onChecklist={() => navigate(`/my-journey?tab=${stage.journeyTab}`)}
                          onMark={() => void handleMarkCurrent(stage.id)}
                        />
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>

        <div className="mt-16 flex flex-col items-stretch justify-between gap-6 rounded-sm border border-border bg-surface-2 p-8 md:flex-row md:items-center">
          <div>
            <h2 className="mb-2 text-2xl font-bold sm:text-3xl">{t("needPersonalizedRoadmap")}</h2>
            <p className="text-sm font-medium text-muted-foreground">{t("aiRoadmapDesc")}</p>
            <div className="mt-4 flex flex-wrap gap-3 text-sm">
              <Link to="/panfilo/case" className="font-bold text-accent hover:underline">
                Panfilo case
              </Link>
              <button
                type="button"
                onClick={() => navigate("/specialists")}
                className="font-bold text-muted-foreground hover:text-foreground sm:hidden"
              >
                {t("findSpecialists")}
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/my-journey")}
            className="inline-flex items-center justify-center gap-3 rounded-sm bg-cta px-8 py-4 font-bold text-cta-foreground transition-all hover:opacity-90 group"
          >
            {t("generateMyPlan")}{" "}
            <ArrowRight size={20} className="transition-transform group-hover:translate-x-1" />
          </button>
        </div>
      </div>
    </div>
  );
}
