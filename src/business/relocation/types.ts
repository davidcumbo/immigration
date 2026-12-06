/** Relocation (HIMMIH Business product) — the shapes the business_relocation_* functions return (20261022110000_himmih_business_relocation.sql). */

export const RELOCATION_STAGES = ['intake', 'assessment', 'visa', 'relocation', 'arrived'] as const;
export type RelocationStage = typeof RELOCATION_STAGES[number];

export const RELOCATION_STATUSES = ['open', 'on_hold', 'closed'] as const;
export type RelocationStatus = typeof RELOCATION_STATUSES[number];

export type RelocationLinkStatus = 'none' | 'invited' | 'linked' | 'declined' | 'revoked';

export const RELOCATION_TASK_STATUSES = ['todo', 'in_progress', 'done'] as const;
export type RelocationTaskStatus = typeof RELOCATION_TASK_STATUSES[number];

export interface RelocationEmployee {
  id: string;
  name: string | null;
  username: string | null;
  avatar_url: string | null;
}

export interface RelocationCaseRow {
  id: string;
  organization_id: string;
  employee_name: string;
  role_title: string | null;
  origin_country: string | null;
  destination_country: string | null;
  destination_city: string | null;
  stage: RelocationStage;
  status: RelocationStatus;
  target_date: string | null;
  budget_amount: number | null;
  budget_currency: string | null;
  link_status: RelocationLinkStatus;
  employee: RelocationEmployee | null;
  tasks_total: number;
  tasks_open: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

export interface RelocationTask {
  id: string;
  title: string;
  status: RelocationTaskStatus;
  due_date: string | null;
  sort_order: number;
  assignee: { id: string; name: string | null } | null;
  completed_at: string | null;
  created_at: string;
}

export interface RelocationEvent {
  id: number;
  kind: 'created' | 'updated' | 'stage_changed' | 'status_changed' | 'task_added' | 'task_updated' | 'note' | 'invited' | 'linked' | 'declined' | 'unlinked';
  from_value: string | null;
  to_value: string | null;
  note: string | null;
  actor_kind: 'member' | 'employee' | 'system';
  actor_name: string | null;
  created_at: string;
}

/** What a linked person shares: the stage of their journey and the count of their tasks — nothing else. */
export interface EmployeeProgress {
  stage: string | null;
  tasks_total: number;
  tasks_done: number;
  tasks_overdue: number;
  progress_percent: number;
  updated_at: string | null;
}

/** Organizational plan fields from the linked person's Painel de Viagem (no docs/notes/task titles). */
export interface LinkedPlan {
  full_name: string | null;
  origin_country: string | null;
  destination_country: string | null;
  destination_city: string | null;
  target_date: string | null;
  role_title: string | null;
  goal_type: string | null;
  visa_type: string | null;
  timeline: string | null;
  updated_at: string | null;
}

/** Live Relocação dashboard mirror — only present after the person grants access (`link_status = linked`). */
export interface SharedDashboardProfile {
  full_name: string | null;
  origin_country: string | null;
  destination_country: string | null;
  nationality: string | null;
  purpose: string | null;
  goal_type: string | null;
  visa_type: string | null;
  current_stage: string | null;
  planning_stage: string | null;
  timeline: string | null;
  travel_date: string | null;
  initial_budget: number | null;
  budget_currency: string | null;
  current_city: string | null;
  current_job_title: string | null;
  updated_at: string | null;
}

export interface SharedDashboardTask {
  id: string;
  title: string;
  status: string;
  priority: string;
  due_date: string | null;
  stage: string | null;
  category: string;
  source: string;
}

export interface SharedDashboardDocument {
  id: string;
  title: string;
  level: number;
  status: string;
  uploaded: boolean;
  ai_verified: boolean;
}

export interface SharedMoneyTotal {
  currency: string;
  total: number;
}

export interface SharedDashboardMilestone {
  id: string;
  title: string;
  stage: string | null;
  target_date: string | null;
  reached_at: string | null;
}

export interface SharedDashboardActivity {
  id: string;
  actor: string;
  action: string;
  entity: string;
  entity_id: string | null;
  created_at: string;
}

export interface SharedDashboard {
  generated_at: string;
  profile: SharedDashboardProfile | null;
  tasks: {
    total: number;
    done: number;
    todo: number;
    in_progress: number;
    blocked: number;
    overdue: number;
    progress_percent: number;
    items: SharedDashboardTask[];
  };
  documents: {
    total: number;
    uploaded: number;
    approved: number;
    needs_correction: number;
    pending: number;
    items: SharedDashboardDocument[];
  };
  budget: {
    items: number;
    planned: SharedMoneyTotal[];
    spent: SharedMoneyTotal[];
    by_category: Array<SharedMoneyTotal & { category: string }>;
  };
  milestones: {
    reached: number;
    total: number;
    upcoming: SharedDashboardMilestone[];
  };
  assessment: {
    id: string;
    destination_country: string;
    destination_code: string | null;
    created_at: string;
    summary: string;
    pathways: number;
    top: { name: string; eligibility: string } | null;
  } | null;
  activity: SharedDashboardActivity[];
}

export interface RelocationCaseDetail extends RelocationCaseRow {
  notes: string | null;
  tasks: RelocationTask[];
  events: RelocationEvent[];
  employee_progress: EmployeeProgress | null;
  linked_plan: LinkedPlan | null;
  /** Null while the invite is pending or nobody is linked. */
  shared_dashboard: SharedDashboard | null;
}

export interface RelocationSummary {
  cases: Partial<Record<RelocationStatus, number>>;
  stages: Partial<Record<RelocationStage, number>>;
  linked: number;
  invited: number;
  open_tasks: number;
  overdue_tasks: number;
  budget: { currency: string | null; total: number; other_currencies: number };
  upcoming: Array<{ id: string; employee_name: string; destination_country: string | null; target_date: string; stage: RelocationStage }>;
}

/** The form's shape, exactly what business_relocation_save_case reads. */
export interface RelocationCaseInput {
  employee_name: string;
  role_title: string;
  origin_country: string;
  destination_country: string;
  destination_city: string;
  target_date: string;
  budget_amount: number | null;
  budget_currency: string;
  notes: string;
}
