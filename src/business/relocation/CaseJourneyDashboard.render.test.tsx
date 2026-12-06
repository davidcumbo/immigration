// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SharedDashboard } from './types';
import { CASE_PANEL_PROFILE_FIELDS } from './casePanelDossier';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const [{ setActiveBusinessLanguage }, { default: en }] = await Promise.all([
    import('../i18n/runtime'),
    import('../i18n/en'),
  ]);
  setActiveBusinessLanguage('en', en);
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function fixture(): SharedDashboard {
  return {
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
      total: 3, done: 1, todo: 1, in_progress: 1, blocked: 0, overdue: 1, progress_percent: 33,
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
}

async function mount() {
  const { CaseJourneyDashboard } = await import('./CaseJourneyDashboard');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(createElement(CaseJourneyDashboard, {
      dashboard: fixture(),
      employee: { id: 'u1', name: 'Ana Silva', username: 'ana', avatar_url: null } as never,
    }));
  });
}

function click(label: string) {
  const buttons = Array.from(container!.querySelectorAll('button'));
  const match = buttons.find((btn) => (btn.textContent ?? '').includes(label));
  if (!match) throw new Error(`button not found: ${label}`);
  act(() => { match.click(); });
}

describe('CaseJourneyDashboard render — content parity smoke', () => {
  it('draws home blocks then every tool hub with shared data', async () => {
    await mount();
    const rootEl = container!.querySelector('[data-testid="case-journey-dashboard"]');
    expect(rootEl).not.toBeNull();
    expect(rootEl!.getAttribute('data-view')).toBe('overview');
    expect(container!.textContent).toContain('Ana Silva');
    expect(container!.textContent).toContain('Your tools');
    expect(container!.querySelector('[data-testid="case-panel-has-plans"]')).not.toBeNull();
    expect(container!.querySelector('[data-testid="case-panel-task-overdue"]')).not.toBeNull();
    expect(container!.textContent).toContain('Submit biometrics');
    expect(container!.querySelector('[data-testid="case-panel-generated-at"]')).not.toBeNull();

    click('View guide');
    expect(container!.querySelector('[data-testid="case-panel-overview-guide"]')).not.toBeNull();
    expect(container!.textContent).toContain('General guide');
    act(() => { (container!.querySelector('.biz-journey-back') as HTMLButtonElement).click(); });

    click('Relocation');
    expect(container!.querySelector('[data-testid="case-panel-relocation"]')).not.toBeNull();
    expect(container!.textContent).toContain('To do 1');
    expect(container!.textContent).toContain('1 of 3 done');
    expect(container!.textContent).toContain('Eligible for D7');
    expect(container!.textContent).toContain('Gather passport');
    expect(container!.querySelector('.biz-journey-reloc-grid')).not.toBeNull();
    expect(container!.textContent).toContain('Recent activity');
  });

  it('opens planning dossier with every profile field', async () => {
    await mount();
    click('Planning');
    expect(container!.querySelector('[data-testid="case-panel-planning"]')).not.toBeNull();
    for (const field of CASE_PANEL_PROFILE_FIELDS) {
      expect(container!.querySelector(`[data-profile-field="${field}"]`), field).not.toBeNull();
    }
    expect(container!.textContent).toContain('Focus on D7 path');
    expect(container!.textContent).toContain('Child');
  });

  it('opens documents / financial / logistics / extra hubs with shared rows', async () => {
    await mount();

    click('Documents');
    expect(container!.querySelector('[data-testid="case-panel-documents"]')).not.toBeNull();
    expect(container!.textContent).toContain('Needs correction');
    click('Level 1: origin');
    expect(container!.textContent).toContain('Passport');
    click('Passport');
    expect(container!.querySelector('[data-testid="case-panel-document-detail"]')).not.toBeNull();
    expect(container!.textContent).toContain('Retake photo');

    // back to overview then financial
    const back = container!.querySelector('.biz-journey-back') as HTMLButtonElement;
    act(() => { back.click(); }); // to documents hub
    act(() => { (container!.querySelector('.biz-journey-back') as HTMLButtonElement).click(); }); // overview

    click('Financial control');
    expect(container!.querySelector('[data-testid="case-panel-financial"]')).not.toBeNull();
    click('Income');
    expect(container!.textContent).toContain('Salary top-up');
    act(() => { (container!.querySelector('.biz-journey-back') as HTMLButtonElement).click(); });
    click('Expenses');
    expect(container!.textContent).toContain('Hotel');
    act(() => { (container!.querySelector('.biz-journey-back') as HTMLButtonElement).click(); });
    act(() => { (container!.querySelector('.biz-journey-back') as HTMLButtonElement).click(); });

    click('Logistics');
    click('Packing list');
    expect(container!.textContent).toContain('Adapter');
    act(() => { (container!.querySelector('.biz-journey-back') as HTMLButtonElement).click(); });
    act(() => { (container!.querySelector('.biz-journey-back') as HTMLButtonElement).click(); });

    click('More');
    expect(container!.querySelector('[data-testid="case-panel-extra"]')).not.toBeNull();
    click('Courses');
    expect(container!.textContent).toContain('Portuguese A2');
    act(() => { (container!.querySelector('.biz-journey-back') as HTMLButtonElement).click(); });
    click('Personal notes');
    expect(container!.textContent).toContain('Call the office Monday');
  });

  it('keeps programs hub separate from courses and shows educational screens', async () => {
    await mount();
    click('Programs');
    expect(container!.querySelector('[data-testid="case-panel-programs"]')).not.toBeNull();
    expect(container!.textContent).toContain('DV Lottery');
    expect(container!.textContent).not.toContain('Portuguese A2');
    click('DV Lottery');
    expect(container!.querySelector('[data-testid="case-panel-programs-dv"]')).not.toBeNull();
    expect(container!.textContent).toContain('Confirm country eligibility');
    act(() => { (container!.querySelector('.biz-journey-back') as HTMLButtonElement).click(); });
    click('Express Entry');
    expect(container!.querySelector('[data-testid="case-panel-programs-ee"]')).not.toBeNull();
    expect(container!.textContent).toContain('Language fluency proof');
  });
});
