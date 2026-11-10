/**
 * Checklist templates for Panfilo cases.
 * Labels are product UX copy — not legal advice and not official requirements.
 * Official rules must still come from regulatory sources + citations.
 */

export type PanfiloCaseType =
  | "tourism"
  | "study"
  | "work"
  | "family"
  | "investment"
  | "residence"
  | "other";

export type ChecklistTemplateItem = {
  code: string;
  label: string;
  sort_order: number;
};

const BASE: ChecklistTemplateItem[] = [
  { code: "profile_complete", label: "Complete travel / emigration profile", sort_order: 10 },
  { code: "passport_upload", label: "Upload passport bio page", sort_order: 20 },
  { code: "docs_review", label: "Review uploaded documents", sort_order: 30 },
  { code: "consultant_review", label: "Await consultant review before any external send", sort_order: 90 },
];

const BY_TYPE: Record<PanfiloCaseType, ChecklistTemplateItem[]> = {
  tourism: [
    ...BASE,
    { code: "travel_insurance", label: "Confirm travel insurance (if required for your trip)", sort_order: 40 },
    { code: "itinerary", label: "Prepare trip itinerary draft", sort_order: 50 },
  ],
  study: [
    ...BASE,
    { code: "admission_letter", label: "Upload admission / enrollment letter", sort_order: 40 },
    { code: "proof_funds_study", label: "Upload proof of funds for study", sort_order: 50 },
    { code: "language_proof", label: "Upload language proof (if applicable)", sort_order: 60 },
  ],
  work: [
    ...BASE,
    { code: "job_offer", label: "Upload job offer / contract", sort_order: 40 },
    { code: "cv_upload", label: "Upload CV / professional résumé", sort_order: 50 },
    { code: "qualifications", label: "Upload diplomas or professional certificates", sort_order: 60 },
  ],
  family: [
    ...BASE,
    { code: "relationship_proof", label: "Upload relationship / kinship proof", sort_order: 40 },
    { code: "sponsor_docs", label: "Upload sponsor documents (if applicable)", sort_order: 50 },
  ],
  investment: [
    ...BASE,
    { code: "investment_proof", label: "Upload investment / business plan evidence", sort_order: 40 },
    { code: "source_of_funds", label: "Upload source-of-funds documentation", sort_order: 50 },
  ],
  residence: [
    ...BASE,
    { code: "criminal_record", label: "Request / upload criminal record certificate", sort_order: 40 },
    { code: "proof_address", label: "Upload proof of address", sort_order: 50 },
    { code: "translations", label: "Plan certified translations / apostille if needed", sort_order: 60 },
  ],
  other: BASE,
};

export function checklistTemplateFor(
  caseType: string,
  destinationCountry?: string | null,
): ChecklistTemplateItem[] {
  const key = (caseType in BY_TYPE ? caseType : "other") as PanfiloCaseType;
  const items = [...BY_TYPE[key]];
  if (destinationCountry && destinationCountry.trim()) {
    items.push({
      code: `destination_${destinationCountry.trim().toUpperCase().slice(0, 8)}`,
      label: `Confirm destination-specific steps for ${destinationCountry.trim().toUpperCase()} with official sources`,
      sort_order: 70,
    });
  }
  return items.sort((a, b) => a.sort_order - b.sort_order);
}
