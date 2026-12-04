/**
 * Journey readiness starts from the account. Empty travel-profile fields take the
 * value the member already saved on `profiles`. A value they set on the journey stays.
 */

export type AccountProfileFacts = {
  full_name?: string | null;
  birth_date?: string | null;
  origin_country?: string | null;
  destination_country?: string | null;
  country?: string | null;
  current_city?: string | null;
  profession?: string | null;
  bio?: string | null;
  interests?: string[] | null;
  spoken_languages?: string[] | null;
};

export type JourneyReadinessFacts = {
  origin_country?: string | null;
  destination_country?: string | null;
  visa_type?: string | null;
  current_status?: string | null;
  purpose?: string | null;
  full_name?: string | null;
  date_of_birth?: string | null;
  nationality?: string | null;
  marital_status?: string | null;
  number_of_dependents?: number | null;
  current_country?: string | null;
  current_city?: string | null;
  legal_status?: string | null;
  has_been_in_destination_country?: boolean | null;
  education_level?: string | null;
  field_of_study?: string | null;
  institution_name?: string | null;
  graduation_year?: string | null;
  current_job_title?: string | null;
  years_of_experience?: number | null;
  professional_field?: string | null;
  has_job_offer_in_destination?: boolean | null;
  monthly_income_range?: string | null;
  savings_range?: string | null;
  has_sponsor?: boolean | null;
  previous_visa_refusal?: boolean | null;
  previous_deportation?: boolean | null;
  previous_illegal_entry?: boolean | null;
  has_valid_visa?: boolean | null;
  goal_type?: string | null;
  timeline?: string | null;
};

const JOURNEY_FIELDS = [
  "origin_country", "destination_country", "visa_type", "current_status", "purpose",
  "full_name", "date_of_birth", "nationality", "marital_status", "number_of_dependents",
  "current_country", "current_city", "legal_status", "has_been_in_destination_country",
  "education_level", "field_of_study", "institution_name", "graduation_year",
  "current_job_title", "years_of_experience", "professional_field", "has_job_offer_in_destination",
  "monthly_income_range", "savings_range", "has_sponsor",
  "previous_visa_refusal", "previous_deportation", "previous_illegal_entry", "has_valid_visa",
  "goal_type", "timeline",
] as const satisfies readonly (keyof JourneyReadinessFacts)[];

function blank(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

function text(value: unknown, max = 120): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function day(value: unknown): string | null {
  const raw = text(value, 40);
  if (!raw) return null;
  return /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : null;
}

/** Journey columns that are still empty and that the account already answered. */
export function journeyBlanksFromAccount(
  journey: JourneyReadinessFacts | null | undefined,
  account: AccountProfileFacts | null | undefined,
): Partial<JourneyReadinessFacts> {
  if (!account) return {};
  const current = journey ?? {};
  const blanks: Partial<JourneyReadinessFacts> = {};
  type StringFact = {
    [K in keyof JourneyReadinessFacts]-?: JourneyReadinessFacts[K] extends string | null | undefined ? K : never;
  }[keyof JourneyReadinessFacts];
  const take = (field: StringFact, value: string | null) => {
    if (!blank(current[field]) || !value) return;
    blanks[field] = value;
  };
  take("full_name", text(account.full_name, 160));
  take("date_of_birth", day(account.birth_date));
  take("origin_country", text(account.origin_country, 80));
  take("destination_country", text(account.destination_country, 80));
  take("current_country", text(account.country, 80));
  take("current_city", text(account.current_city, 80));
  take("current_job_title", text(account.profession, 120));
  return blanks;
}

function filled(value: unknown): boolean {
  if (typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.some((item) => typeof item === "string" && item.trim().length > 0);
  if (typeof value === "number") return value !== 0;
  return !blank(value);
}

/** Share of the readiness fields that are filled, counting the account where the journey is still empty. */
export function profileReadinessPercent(
  journey: JourneyReadinessFacts | null | undefined,
  account: AccountProfileFacts | null | undefined,
): number {
  const merged: JourneyReadinessFacts = { ...(journey ?? {}), ...journeyBlanksFromAccount(journey, account) };
  const slots: unknown[] = JOURNEY_FIELDS.map((field) => merged[field]);
  slots.push(account?.bio, account?.interests, account?.spoken_languages);
  const done = slots.filter(filled).length;
  return Math.round((done / slots.length) * 100);
}
