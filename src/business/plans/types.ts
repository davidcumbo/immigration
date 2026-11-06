/**
 * HIMMIH Business plans as the database returns them (20261106160000_himmih_business_plans.sql:
 * business_plan_status, business_plan_overview, business_admin_plans). Prices are whole US cents.
 */

export type PlanStatus = 'none' | 'trial' | 'active';

export interface PlanLimits {
  members: number;
  open_jobs: number;
  talents: boolean;
  panfilo: boolean;
}

/** business_plan_status: what every member of the organization sees. */
export interface PlanState {
  enabled: boolean;
  card: boolean;
  status: PlanStatus;
  plan_code: string | null;
  plan_name: string | null;
  trial_started_at: string | null;
  trial_ends_at: string | null;
  paid_until: string | null;
  active_until: string | null;
  trial_used: boolean;
  trial_days: number | null;
  limits: PlanLimits | null;
}

export interface PlanOffer {
  code: string;
  name: string;
  duration_months: number;
  price_cents: number;
  currency: 'USD';
  max_members: number;
  max_open_jobs: number;
  includes_talents: boolean;
  includes_panfilo: boolean;
  featured: boolean;
}

export interface PlanPayment {
  id: string;
  plan_name: string;
  duration_months: number;
  amount_cents: number;
  currency: 'USD';
  source: 'card' | 'transfer' | 'staff';
  period_start: string;
  period_end: string;
  status: 'paid' | 'reversed';
  created_at: string;
}

export interface TransferRequest {
  id: string;
  plan_name: string;
  duration_months: number;
  amount_cents: number;
  currency: 'USD';
  reference: string;
  created_at?: string;
}

/** business_plan_overview: the plan page. Billing details only for the roles that read bills. */
export interface PlanOverview extends PlanState {
  can_buy: boolean;
  usage: { members: number; pending_invitations: number; open_jobs: number };
  plans: PlanOffer[];
  pending_request: TransferRequest | null;
  last_request: { status: 'rejected'; plan_name: string; review_note: string | null; reviewed_at: string } | null;
  payments: PlanPayment[];
}

export interface AdminPlan extends PlanOffer {
  is_active: boolean;
  sort_order: number;
  updated_at: string;
}

export interface AdminPlans {
  can_change: boolean;
  settings: { trial_days: number; trial_plan_code: string; launched_at: string | null; enabled: boolean; card: boolean };
  plans: AdminPlan[];
  requests: Array<TransferRequest & { organization_id: string; organization_name: string; country_code: string; requested_by: string | null; created_at: string }>;
  payments: Array<PlanPayment & { organization_id: string | null; organization_name: string }>;
  organizations: Array<{ id: string; name: string; country_code: string; status: PlanStatus; active_until: string | null; plan_code: string | null }>;
}

export interface FoundOrganization {
  id: string;
  name: string;
  country_code: string;
  verification_status: string;
  status: string;
  plan: PlanStatus;
  active_until: string | null;
}
