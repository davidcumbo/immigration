import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/business/relocation/CaseJourneyDashboard.tsx'),
  'utf8',
);

/** Every SharedDashboard top-level / nested fact the case Painel must touch for parity. */
const REQUIRED_TOUCHES = [
  'dashboard.profile',
  'tasks.progress_percent',
  'tasks.todo',
  'tasks.in_progress',
  'tasks.blocked',
  'tasks.overdue',
  'tasks.items',
  'docs.needs_correction',
  'docs.items',
  'budget.planned_items',
  'budget.expenses',
  'budget.by_category',
  'budget.planned',
  'budget.spent',
  'milestones.upcoming',
  'milestones.reached_items',
  'logistics.packing',
  'logistics.arrival',
  'logistics.contacts',
  'dashboard.courses',
  'dashboard.notes',
  'plan_outputs',
  'dashboard.dependents',
  'dashboard.assessment',
  'dashboard.activity',
  'dashboard.generated_at',
  "category === 'income'",
  'item.level === 1',
  'item.level === 2',
  'doc.uploaded',
  'doc.ai_verified',
  'doc.ai_feedback',
  'event.actor',
  'course.end_date',
  'notes.updated_at',
  'discovery_completed_at',
];

describe('CaseJourneyDashboard — shared_dashboard field coverage', () => {
  it('touches every shared payload surface needed for Painel parity', () => {
    for (const needle of REQUIRED_TOUCHES) {
      expect(SOURCE, needle).toContain(needle);
    }
  });

  it('mirrors JOURNEY_SCREENS hub ids for copied tools (no chat / Programs)', () => {
    for (const screen of [
      'origin', 'destination', 'generate',
      'income', 'expenses',
      'packing', 'arrival', 'contacts',
      'courses', 'notes',
    ]) {
      expect(SOURCE).toContain(`'${screen}'`);
    }
    expect(SOURCE).not.toContain("'chat'");
    expect(SOURCE).not.toContain("'dv_lottery'");
    expect(SOURCE).not.toContain("'express_entry'");
    expect(SOURCE).not.toContain("'other_programs'");
  });

  it('opens overview guide and document detail from shared facts', () => {
    expect(SOURCE).toContain("setView('guide')");
    expect(SOURCE).toContain('doc:');
    expect(SOURCE).toContain('ChatMarkdown');
    expect(SOURCE).toContain('relocation.panel.progressOf');
  });
});
