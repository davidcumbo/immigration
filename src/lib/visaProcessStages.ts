/**
 * The 11 canonical visa/travel process stages shown on `/process`.
 *
 * This is the single source of truth for stage order and ids — it mirrors the
 * "Panfilo.ai — Timeline do Processo de Visto" reference used by the AI assistant
 * (see `supabase/migrations/20260731140000_panfilo_visa_process_timeline.sql`) and
 * matches the `journey_profiles.current_stage` CHECK constraint, so a value written
 * here is always one the DB accepts and the AI already reasons about.
 *
 * `journeyTab` points each stage at the `/my-journey` tab with the matching
 * checklist, so "Ver Checklist" lands the user in the right place instead of
 * always the overview.
 */

export type JourneyTabId =
  | 'overview'
  | 'planning'
  | 'documents'
  | 'financial'
  | 'logistics'
  | 'prep'
  | 'programs'
  | 'extra';

export interface VisaProcessStage {
  id: string;
  titleKey: string;
  descKey: string;
  journeyTab: JourneyTabId;
}

export const VISA_PROCESS_STAGES: VisaProcessStage[] = [
  { id: 'planning', titleKey: 'stagePlanning', descKey: 'stagePlanningDesc', journeyTab: 'planning' },
  { id: 'passport', titleKey: 'stagePassport', descKey: 'stagePassportDesc', journeyTab: 'documents' },
  { id: 'gather_documents', titleKey: 'stageGatherDocuments', descKey: 'stageGatherDocumentsDesc', journeyTab: 'documents' },
  { id: 'apply_visa', titleKey: 'stageApplyVisa', descKey: 'stageApplyVisaDesc', journeyTab: 'documents' },
  { id: 'interview_biometrics', titleKey: 'stageInterviewBiometrics', descKey: 'stageInterviewBiometricsDesc', journeyTab: 'prep' },
  { id: 'consular_review', titleKey: 'stageConsularReview', descKey: 'stageConsularReviewDesc', journeyTab: 'documents' },
  { id: 'receive_visa', titleKey: 'stageReceiveVisa', descKey: 'stageReceiveVisaDesc', journeyTab: 'documents' },
  { id: 'prepare_trip', titleKey: 'stagePrepareTrip', descKey: 'stagePrepareTripDesc', journeyTab: 'logistics' },
  { id: 'checkin_boarding', titleKey: 'stageCheckinBoarding', descKey: 'stageCheckinBoardingDesc', journeyTab: 'logistics' },
  { id: 'immigration_destination', titleKey: 'stageImmigrationDestination', descKey: 'stageImmigrationDestinationDesc', journeyTab: 'logistics' },
  { id: 'country_entry', titleKey: 'stageCountryEntry', descKey: 'stageCountryEntryDesc', journeyTab: 'logistics' },
];

export const visaProcessStageIndex = (stageId: string | null | undefined): number =>
  stageId ? VISA_PROCESS_STAGES.findIndex((s) => s.id === stageId) : -1;

/** Consecutive stages that share the same My Journey tab (for denser /process UI). */
export type VisaProcessStageGroup = {
  journeyTab: JourneyTabId;
  stages: Array<VisaProcessStage & { absoluteIndex: number }>;
};

export function groupVisaProcessStagesByTab(
  stages: readonly VisaProcessStage[] = VISA_PROCESS_STAGES,
): VisaProcessStageGroup[] {
  const groups: VisaProcessStageGroup[] = [];
  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i];
    const last = groups[groups.length - 1];
    if (last && last.journeyTab === stage.journeyTab) {
      last.stages.push({ ...stage, absoluteIndex: i });
    } else {
      groups.push({
        journeyTab: stage.journeyTab,
        stages: [{ ...stage, absoluteIndex: i }],
      });
    }
  }
  return groups;
}
