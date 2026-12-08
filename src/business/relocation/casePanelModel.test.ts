import { describe, expect, it } from 'vitest';
import {
  CASE_PANEL_TOOLS,
  casePanelDocsBadge,
  casePanelMoneyTotals,
  casePanelProgress,
  casePanelReadinessPercent,
} from './casePanelModel';
import type { SharedDashboard } from './types';

function emptyDashboard(partial: Partial<SharedDashboard> = {}): SharedDashboard {
  return {
    generated_at: '2026-12-06T00:00:00Z',
    profile: null,
    tasks: { total: 0, done: 0, todo: 0, in_progress: 0, blocked: 0, overdue: 0, progress_percent: 0, items: [] },
    documents: { total: 0, uploaded: 0, approved: 0, needs_correction: 0, pending: 0, items: [] },
    budget: { items: 0, planned: [], spent: [], by_category: [], planned_items: [], expenses: [] },
    milestones: { reached: 0, total: 0, upcoming: [], reached_items: [] },
    logistics: { packing: { total: 0, packed: 0, items: [] }, arrival: { total: 0, done: 0, items: [] }, contacts: [] },
    courses: [],
    notes: null,
    plan_outputs: null,
    dependents: [],
    assessment: null,
    activity: [],
    ...partial,
  };
}

describe('casePanelModel — Painel parity helpers', () => {
  it('exposes Painel tools except chat/Programs (owner: stay on member)', () => {
    expect([...CASE_PANEL_TOOLS]).toEqual([
      'relocation', 'planning', 'documents', 'financial', 'prep', 'logistics', 'extra',
    ]);
    expect(CASE_PANEL_TOOLS).not.toContain('programs');
  });

  it('computes readiness from filled profile fields', () => {
    expect(casePanelReadinessPercent(null)).toBe(0);
    expect(casePanelReadinessPercent({
      full_name: 'Jesus Bro',
      origin_country: 'AO',
      destination_country: 'PT',
      visa_type: null,
      current_status: null,
      purpose: null,
      date_of_birth: null,
      nationality: null,
      marital_status: null,
      number_of_dependents: null,
      current_country: null,
      current_city: null,
      legal_status: null,
      has_been_in_destination_country: null,
      education_level: null,
      field_of_study: null,
      institution_name: null,
      graduation_year: null,
      current_job_title: null,
      years_of_experience: null,
      professional_field: null,
      has_job_offer_in_destination: null,
      monthly_income_range: null,
      savings_range: null,
      has_sponsor: null,
      previous_visa_refusal: null,
      previous_deportation: null,
      previous_illegal_entry: null,
      has_valid_visa: null,
      goal_type: null,
      timeline: null,
      planning_stage: null,
      current_stage: null,
      travel_date: null,
      initial_budget: null,
      budget_currency: null,
      financial_capacity: null,
      risk_level: null,
      updated_at: null,
    })).toBeGreaterThan(0);
  });

  it('builds overall progress and next step from shared dashboard facts', () => {
    const progress = casePanelProgress(emptyDashboard({
      profile: {
        full_name: 'Jesus Bro',
        origin_country: 'AO',
        destination_country: 'PT',
        goal_type: 'work',
        visa_type: 'D7',
        planning_stage: 'has_plans',
        current_status: 'intake',
        date_of_birth: null,
        nationality: null,
        marital_status: null,
        number_of_dependents: null,
        current_country: null,
        current_city: null,
        legal_status: null,
        has_been_in_destination_country: null,
        education_level: null,
        field_of_study: null,
        institution_name: null,
        graduation_year: null,
        current_job_title: null,
        years_of_experience: null,
        professional_field: null,
        has_job_offer_in_destination: null,
        monthly_income_range: null,
        savings_range: null,
        has_sponsor: null,
        previous_visa_refusal: null,
        previous_deportation: null,
        previous_illegal_entry: null,
        has_valid_visa: null,
        purpose: null,
        timeline: null,
        current_stage: null,
        travel_date: null,
        initial_budget: null,
        budget_currency: null,
        financial_capacity: null,
        risk_level: null,
        updated_at: null,
      },
      documents: {
        total: 1,
        uploaded: 0,
        approved: 0,
        needs_correction: 0,
        pending: 1,
        items: [{
          id: 'd1', title: 'Passaporte', description: null, level: 1, status: 'pending',
          uploaded: false, ai_verified: false, is_pinned: false, is_completed: false, ai_feedback: null,
        }],
      },
    }));
    expect(progress.phases).toHaveLength(6);
    expect(progress.statusLabel).toBe('intake');
    // Plan signals are filled but readiness is still low → next step stays on the profile.
    expect(progress.nextKind).toBe('profile');
    expect(progress.nextDocumentTitle).toBe('Passaporte');
    expect(progress.nextDocumentUploaded).toBe(false);
    expect(progress.readiness).toBeLessThan(80);
    expect(progress.overall).toBeGreaterThanOrEqual(0);
    expect(progress.overall).toBeLessThanOrEqual(100);
  });

  it('formats the documents tool badge like the Painel (approved/total)', () => {
    expect(casePanelDocsBadge(emptyDashboard())).toBeUndefined();
    expect(casePanelDocsBadge(emptyDashboard({
      documents: { total: 4, uploaded: 2, approved: 1, needs_correction: 0, pending: 3, items: [] },
    }))).toBe('1/4');
  });

  it('balances money as initial + income − expenses (member formula)', () => {
    const totals = casePanelMoneyTotals(emptyDashboard({
      profile: {
        ...emptyDashboard().profile!,
        initial_budget: 1000,
        budget_currency: 'EUR',
      } as never,
      budget: {
        items: 0,
        planned: [],
        spent: [{ currency: 'EUR', total: 200 }],
        by_category: [],
        planned_items: [],
        expenses: [
          { id: 'i1', description: 'Pay', category: 'income', amount: 500, currency: 'EUR', date: null },
          { id: 'e1', description: 'Fee', category: 'fees', amount: 200, currency: 'EUR', date: null },
        ],
      },
    }));
    expect(totals.income).toBe(500);
    expect(totals.spent).toBe(200);
    expect(totals.balance).toBe(1300);
  });
});
