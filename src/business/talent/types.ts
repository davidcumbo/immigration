export const EMPLOYMENT_TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY', 'INTERNSHIP', 'VOLUNTEER'] as const;
export const WORKPLACES = ['ONSITE', 'HYBRID', 'REMOTE'] as const;
export const SALARY_PERIODS = ['HOUR', 'MONTH', 'YEAR'] as const;
export const EDUCATION_LEVELS = ['NONE', 'SECONDARY', 'VOCATIONAL', 'BACHELOR', 'MASTER', 'DOCTORATE'] as const;
export const LANGUAGE_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'NATIVE'] as const;
/** Currencies offered first; any ISO code saved earlier is kept. */
export const CURRENCIES = ['USD', 'EUR', 'CAD', 'GBP', 'CHF', 'AOA', 'BRL', 'MZN', 'CVE', 'XOF', 'XAF', 'ZAR', 'NGN', 'AUD'] as const;
export const MAX_SKILLS = 8;
export const MAX_LANGUAGES = 5;
export interface RequiredLanguage { language: string; level: string | null }
/** Pipeline order. WITHDRAWN is the candidate's own action and never a target for the team. */
export const PIPELINE = ['APPLIED', 'SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED'] as const;
export const ALL_STAGES = [...PIPELINE, 'WITHDRAWN'] as const;
export const CLOSED_STAGES = ['HIRED', 'REJECTED', 'WITHDRAWN'];
export const INTERVIEW_MODES = ['VIDEO', 'PHONE', 'ONSITE'] as const;

export type JobStatus = 'DRAFT' | 'OPEN' | 'PAUSED' | 'CLOSED';
export type Stage = typeof ALL_STAGES[number];

export interface TalentJobRow {
  id: string;
  title: string;
  status: JobStatus;
  employment_type: string;
  workplace: string;
  country_code: string;
  city: string | null;
  published_at: string | null;
  closes_at: string | null;
  updated_at: string;
  applications_count: number;
  stage_counts: Partial<Record<Stage, number>>;
}

export interface TalentJob {
  id: string;
  organization_id: string;
  title: string;
  description: string;
  employment_type: string;
  workplace: string;
  country_code: string;
  city: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: string | null;
  visa_sponsorship: boolean;
  relocation_support: boolean;
  accepts_foreign_candidates?: boolean | null;
  origin_country_codes?: string[];
  min_experience_years?: number | null;
  min_education?: string | null;
  required_languages?: RequiredLanguage[];
  skills?: string[];
  status: JobStatus;
  applications_count: number;
  published_at: string | null;
  closes_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Candidate {
  id?: string | null;
  full_name: string | null;
  username: string | null;
  avatar_url: string | null;
  current_city: string | null;
  country: string | null;
  profession: string | null;
  spoken_languages?: string[] | null;
}

export interface ApplicationRow {
  id: string;
  stage: Stage;
  created_at: string;
  stage_changed_at: string;
  /** HIMMIH account id — present after the Conexões migration. */
  applicant_id?: string | null;
  job: { id: string; title: string };
  candidate: Candidate;
  has_cv: boolean;
}

export interface Interview {
  id: string;
  scheduled_at: string;
  duration_minutes: number;
  mode: string;
  details: string | null;
  status: 'SCHEDULED' | 'CANCELLED' | 'DONE';
}

export interface ApplicationDetail {
  id: string;
  stage: Stage;
  created_at: string;
  stage_changed_at: string;
  applicant_id?: string | null;
  cover_letter: string | null;
  has_cv: boolean;
  job: { id: string; title: string; status: JobStatus };
  candidate: Candidate;
  events: Array<{ id: number; kind: string; from_stage: string | null; to_stage: string | null; actor_kind: string; created_at: string; actor_name: string | null }>;
  notes: Array<{ id: string; body: string; created_at: string; author_name: string | null; is_mine: boolean }>;
  interviews: Interview[];
}

export interface TalentSummary {
  jobs: Partial<Record<JobStatus, number>>;
  applications: Partial<Record<Stage, number>>;
  upcoming_interviews: Array<{ id: string; application_id: string; scheduled_at: string; mode: string; candidate: string | null; job: string | null }>;
}
