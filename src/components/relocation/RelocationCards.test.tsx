// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardTask, RelocationDashboard } from '../../lib/relocationClient';

// The page's words are their keys here, filled the way the real dictionary fills them.
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => (key === 'relocTasksAll' ? 'all ({n})' : key), language: 'pt' }) }));

import { ActionPlanCard, BudgetCard, DocumentsCard, OverviewCard } from './RelocationCards';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/**
 * The Relocação tab is the panel's hub: each card summarises one place and opens it, and the action
 * plan is the one list of the member's tasks — the next ones, and on request all of them.
 */

const task = (id: string, title: string, status: DashboardTask['status']): DashboardTask => ({
  id, title, status, priority: 'normal', due_date: null, stage: null, category: 'documents', source: 'member',
});

const NEXT = [task('t1', 'Pedir o registo criminal', 'todo'), task('t2', 'Traduzir o diploma', 'in_progress')];
const ALL = [...NEXT, task('t3', 'Tirar fotografias', 'todo'), task('t4', 'Abrir conta bancária', 'done')];

const TASKS: RelocationDashboard['tasks'] = { total: 4, done: 1, todo: 2, in_progress: 1, blocked: 0, overdue: 0, progress_percent: 25, next: NEXT };

const DASHBOARD = {
  generated_at: '2026-10-24T08:00:00Z',
  profile: {
    full_name: 'Ana', origin_country: 'Angola', destination_country: 'Portugal', nationality: 'Angolana', purpose: 'work',
    goal_type: 'work', visa_type: 'D1', current_stage: 'documents', planning_stage: 'has_plans', timeline: null, travel_date: null,
    initial_budget: 5000, budget_currency: 'EUR', updated_at: null,
  },
  tasks: TASKS,
  documents: {
    total: 3, uploaded: 1, approved: 1, needs_correction: 1, pending: 2,
    next: [
      { id: 'd1', title: 'Passaporte', level: 1, status: 'approved', uploaded: true, ai_verified: true },
      { id: 'd2', title: 'Registo criminal', level: 1, status: 'pending', uploaded: false, ai_verified: false },
    ],
  },
  budget: { items: 1, planned: [{ currency: 'EUR', total: 800 }], spent: [], by_category: [] },
  milestones: { reached: 0, total: 0, upcoming: [] },
  notifications: { unread: 0, latest: [] },
  assessment: null,
  activity: [],
} as RelocationDashboard;

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(node: React.ReactNode) {
  act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));
}

const buttons = () => Array.from(host.querySelectorAll('button'));
const button = (label: string) => buttons().find((entry) => entry.textContent?.includes(label));
const titles = () => Array.from(host.querySelectorAll('.reloc-row-title')).map((entry) => entry.textContent);

describe('the action plan is the one list of the member\'s tasks', () => {
  it('shows the progress, the next tasks, and every task — the completed included — on request', () => {
    render(<ActionPlanCard tasks={TASKS} all={ALL} onAdd={() => {}} onEdit={() => {}} onToggle={() => {}} busyId={null} />);
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('25');
    expect(titles()).toEqual(['Pedir o registo criminal', 'Traduzir o diploma']);

    const more = button('all (4)');
    expect(more?.getAttribute('aria-expanded')).toBe('false');
    act(() => more!.click());
    expect(titles()).toEqual(['Pedir o registo criminal', 'Traduzir o diploma', 'Tirar fotografias', 'Abrir conta bancária']);
    // A completed task can be reopened from the same list.
    expect(host.querySelector('.reloc-row--done')?.textContent).toContain('relocReopen');
    // Action sits under the copy so titles are not squeezed beside the button.
    expect(host.querySelector('.reloc-row')?.classList.contains('reloc-row--stack')).toBe(true);

    act(() => button('relocTasksFewer')!.click());
    expect(titles()).toHaveLength(2);
  });

  it('offers no longer list when the server did not send one, or when there is nothing more to show', () => {
    render(<ActionPlanCard tasks={TASKS} all={null} onAdd={() => {}} onEdit={() => {}} onToggle={() => {}} busyId={null} />);
    expect(host.querySelector('[aria-expanded]')).toBeNull();
    render(<ActionPlanCard tasks={TASKS} all={NEXT} onAdd={() => {}} onEdit={() => {}} onToggle={() => {}} busyId={null} />);
    expect(host.querySelector('[aria-expanded]')).toBeNull();
  });
});

describe('the other cards summarise their place and open it', () => {
  it('documents: counts, what needs correcting, the next one to send — each opens the Documentos tab', () => {
    const onOpen = vi.fn();
    render(<DocumentsCard documents={DASHBOARD.documents} onOpen={onOpen} />);
    expect(host.textContent).toContain('relocDocsToFix');
    // Only the next document is drawn here — the one still to send — not a second copy of the documents tab.
    expect(titles()).toEqual(['Registo criminal']);
    act(() => button('Registo criminal')!.click());
    act(() => button('relocOpenDocuments')!.click());
    expect(onOpen).toHaveBeenCalledTimes(2);
  });

  it('budget: planned against spent, and the expenses themselves in the Controlo Financeiro tab', () => {
    const onOpenExpenses = vi.fn();
    render(<BudgetCard dashboard={DASHBOARD} onAdd={() => {}} onOpenExpenses={onOpenExpenses} />);
    act(() => button('relocOpenExpenses')!.click());
    expect(onOpenExpenses).toHaveBeenCalledTimes(1);
  });

  it('overview: the plan\'s facts and the step-by-step process one tap away, with no second stage or progress bar', () => {
    render(<OverviewCard dashboard={DASHBOARD} entitlements={null} onEdit={() => {}} />);
    expect(host.querySelector('a[href="/process"]')?.textContent).toBe('relocSeeProcess');
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
    expect(host.querySelector('.reloc-stepper')).toBeNull();
  });
});
