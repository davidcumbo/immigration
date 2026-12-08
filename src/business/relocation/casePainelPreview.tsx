/**
 * Isolated DEV preview of the case Painel mirror (no Business auth).
 * Served by `node scripts/case-painel-preview.mjs`.
 */
import { createRoot } from 'react-dom/client';
import { createElement, StrictMode, useState } from 'react';
import '../business.css';
import { setActiveBusinessLanguage } from '../i18n/runtime';
import en from '../i18n/en';
import type { SharedDashboard } from './types';
import { CaseJourneyDashboard } from './CaseJourneyDashboard';

setActiveBusinessLanguage('en', en);

const fixture: SharedDashboard = {
  generated_at: '2026-12-06T12:00:00Z',
  profile: {
    full_name: 'Ana Silva',
    date_of_birth: '1990-04-12',
    origin_country: 'AO',
    destination_country: 'PT',
    nationality: 'AO',
    marital_status: 'single',
    number_of_dependents: 1,
    purpose: 'work',
    goal_type: 'work',
    visa_type: 'D7',
    current_status: 'intake',
    current_stage: 'documents',
    planning_stage: 'has_plans',
    timeline: '6 months',
    travel_date: '2027-06-01',
    initial_budget: 10000,
    budget_currency: 'EUR',
    financial_capacity: 12000,
    current_country: 'AO',
    current_city: 'Luanda',
    legal_status: 'citizen',
    has_been_in_destination_country: false,
    education_level: 'bachelor',
    field_of_study: 'Law',
    institution_name: 'UAN',
    graduation_year: '2014',
    current_job_title: 'Analyst',
    years_of_experience: 8,
    professional_field: 'legal',
    has_job_offer_in_destination: false,
    monthly_income_range: '1000-2000',
    savings_range: '5000-10000',
    has_sponsor: false,
    previous_visa_refusal: false,
    previous_deportation: false,
    previous_illegal_entry: false,
    has_valid_visa: false,
    risk_level: 'low',
    updated_at: '2026-12-01T10:00:00Z',
  },
  tasks: {
    total: 4, done: 1, todo: 2, in_progress: 1, blocked: 0, overdue: 1, progress_percent: 25,
    items: [
      { id: 't1', title: 'Gather passport', status: 'todo', priority: 'high', due_date: '2026-12-20', stage: 'documents', category: 'docs', source: 'member' },
      { id: 't2', title: 'Budget review', status: 'in_progress', priority: 'med', due_date: null, stage: 'financial', category: 'money', source: 'panfilo' },
      { id: 't3', title: 'Old task', status: 'done', priority: 'low', due_date: null, stage: null, category: 'other', source: 'member' },
      { id: 't4', title: 'Submit biometrics', status: 'todo', priority: 'high', due_date: '2026-01-01', stage: 'documents', category: 'docs', source: 'member' },
    ],
  },
  documents: {
    total: 2, uploaded: 1, approved: 0, needs_correction: 1, pending: 1,
    items: [
      { id: 'd1', title: 'Passport', description: 'scan', level: 1, status: 'needs_correction', uploaded: true, ai_verified: false, is_pinned: true, is_completed: false, ai_feedback: 'Retake photo' },
      { id: 'd2', title: 'Lease', description: null, level: 2, status: 'pending', uploaded: false, ai_verified: false, is_pinned: false, is_completed: false, ai_feedback: null },
    ],
  },
  budget: {
    items: 2,
    planned: [{ currency: 'EUR', total: 8000 }],
    spent: [{ currency: 'EUR', total: 1200 }],
    by_category: [{ category: 'housing', currency: 'EUR', total: 900 }],
    planned_items: [{ id: 'b1', label: 'Flight', category: 'travel', planned_amount: 600, currency: 'EUR', stage: 'travel' }],
    expenses: [
      { id: 'e1', description: 'Salary top-up', category: 'income', amount: 500, currency: 'EUR', date: '2026-11-01' },
      { id: 'e2', description: 'Hotel', category: 'travel', amount: 200, currency: 'EUR', date: '2026-11-02' },
    ],
  },
  milestones: {
    reached: 1, total: 2,
    upcoming: [{ id: 'm1', title: 'Submit visa', stage: 'application', target_date: '2027-01-15', reached_at: null, description: 'Consulate' }],
    reached_items: [{ id: 'm2', title: 'Profile ready', stage: 'profile', target_date: null, reached_at: '2026-11-10', description: null }],
  },
  logistics: {
    packing: { total: 1, packed: 0, items: [{ id: 'p1', item: 'Adapter', category: 'electronics', is_packed: false }] },
    arrival: { total: 1, done: 1, items: [{ id: 'a1', step: 'Register address', is_completed: true }] },
    contacts: [{ id: 'c1', name: 'Embassy', phone: '+351', type: 'official' }],
  },
  courses: [{ id: 'co1', name: 'Portuguese A2', institution: 'Camões', status: 'active', start_date: '2026-10-01', end_date: '2027-03-01' }],
  notes: { content: 'Call the office Monday', updated_at: '2026-12-02T09:00:00Z' },
  plan_outputs: {
    discovery_plan: 'Focus on D7 path',
    situation_analysis: 'Strong savings',
    interview_prep_content: 'Practice purpose answers',
    discovery_completed_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-15T00:00:00Z',
  },
  dependents: [{ id: 'dep1', label: 'Child', relationship: 'child', age_band: '6-12', needs_visa: true, needs_school: true, notes: null }],
  assessment: {
    id: 'as1', destination_country: 'Portugal', destination_code: 'PT', created_at: '2026-11-01T00:00:00Z',
    summary: 'Eligible for D7', pathways: 2, top: { name: 'D7', eligibility: 'high' },
    pathway_list: [{ name: 'D7', eligibility: 'high', rank: 1 }, { name: 'Work', eligibility: 'medium', rank: 2 }],
  },
  activity: [{ id: 'act1', actor: 'Ana', action: 'updated', entity: 'task', entity_id: 't1', title: 'Gather passport', created_at: '2026-12-01T08:00:00Z' }],
};

function Preview() {
  const [key] = useState(0);
  return (
    <div style={{ maxWidth: 720, margin: '0 auto', padding: 16 }} data-testid="case-painel-preview">
      <p style={{ color: '#818384', fontSize: 13, marginBottom: 12 }}>
        Case Painel preview — linked shared_dashboard fixture (no chat / Programs)
      </p>
      <CaseJourneyDashboard
        key={key}
        dashboard={fixture}
        employee={{ id: 'u1', name: 'Ana Silva', username: 'ana', avatar_url: null } as never}
        officeStage="documents"
        officeStatus="open"
      />
    </div>
  );
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(createElement(StrictMode, null, createElement(Preview)));
}
