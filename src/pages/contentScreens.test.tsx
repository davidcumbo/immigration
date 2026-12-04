// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssessmentRecord } from '../lib/assessmentClient';

// Emigration process is a single roadmap of ProcessStageRow cards (not Settings-style
// ?section= screens). Assessment still uses the list / ?section= pattern.

const assessment = vi.hoisted(() => ({ latest: null as unknown }));

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: vi.fn() }) }));
vi.mock('../lib/supabase', () => {
  const query: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'upsert']) query[method] = () => query;
  query.maybeSingle = async () => ({ data: null });
  return { supabase: { auth: { getSession: async () => ({ data: { session: null } }) }, from: () => query } };
});
vi.mock('../lib/aiClient', () => ({ AiLimitError: class AiLimitError extends Error {} }));
vi.mock('../lib/assessmentClient', () => ({
  AssessmentQuotaError: class AssessmentQuotaError extends Error {},
  fetchLatestAssessment: async () => assessment.latest,
  requestAssessment: vi.fn(),
}));
vi.mock('../lib/relocationClient', () => ({ fetchRelocationDashboard: async () => null, runConfirmedTool: vi.fn() }));
vi.mock('../components/ai/AiUsageBanner', () => ({ AiUsageBanner: () => null }));
vi.mock('motion/react', async () => {
  const React = await import('react');
  const passthrough = ({ children, ...rest }: { children?: React.ReactNode }) =>
    React.createElement('div', rest, children);
  return { motion: { div: passthrough }, AnimatePresence: passthrough };
});

import { AssessmentPage } from './AssessmentPage';
import { EmigrationProcessPage } from './EmigrationProcessPage';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

async function renderAt(path: string, page: React.ReactElement) {
  act(() => root.render(<MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

const headings = () => Array.from(host.querySelectorAll('h2.ui-list-heading')).map((heading) => heading.textContent);
const barTitle = () => host.querySelector('.ui-bar h1')?.textContent;
const back = () => host.querySelector<HTMLButtonElement | HTMLAnchorElement>('.ui-bar [aria-label="Back"]')!;
const rowLabels = () => Array.from(host.querySelectorAll('.ui-list-row .ui-list-title')).map((title) => title.textContent);
const click = (element: Element | null | undefined) => act(() => (element as HTMLElement).click());
const stageTitles = () => Array.from(host.querySelectorAll('h3')).map((heading) => heading.textContent);
const stageButtons = () => Array.from(host.querySelectorAll('button')).map((button) => button.textContent);

describe('the emigration process: a roadmap of stage cards', () => {
  it('lists every stage on one page, marks the first as current, and offers the plan CTA', async () => {
    await renderAt('/process', <EmigrationProcessPage />);
    expect(barTitle()).toBe('emigrationProcess');
    expect(host.textContent).toContain('youAreHere');
    expect(host.textContent).toContain('needPersonalizedRoadmap');
    expect(stageTitles()).toEqual([
      'stagePlanning',
      'stagePassport',
      'stageGatherDocuments',
      'stageApplyVisa',
      'stageInterviewBiometrics',
      'stageConsularReview',
      'stageReceiveVisa',
      'stagePrepareTrip',
      'stageCheckinBoarding',
      'stageImmigrationDestination',
      'stageCountryEntry',
    ]);
  });

  it('offers checklist, specialists and mark-as-current on stages that are not current', async () => {
    await renderAt('/process', <EmigrationProcessPage />);
    expect(stageButtons()).toEqual(expect.arrayContaining(['viewChecklist', 'findSpecialists', 'markAsCurrentStage']));
    // The current stage (planning while none is stored) keeps checklist/specialists but not mark.
    const firstCard = host.querySelector('h3')?.closest('div.flex-1');
    expect(firstCard?.textContent).toContain('youAreHere');
    expect(firstCard?.textContent).toContain('viewChecklist');
    expect(firstCard?.textContent).toContain('findSpecialists');
    expect(firstCard?.textContent).not.toContain('markAsCurrentStage');
  });

  it('Back returns to Home from the roadmap', async () => {
    await renderAt('/process', <EmigrationProcessPage />);
    expect(back()?.getAttribute('href') || back()?.getAttribute('to')).toBeTruthy();
    expect(barTitle()).toBe('emigrationProcess');
  });
});

const record = (): AssessmentRecord => ({
  id: 'as1', origin_country: 'Angola', destination_country: 'Portugal', destination_code: 'PT', purpose: 'Trabalho',
  summary: 'Resumo.', next_actions: [{ title: 'Reunir documentos', stage: null, priority: 'high', category: 'documents' }],
  disclaimer: 'Aviso.', model_id: 'm', prompt_version: 'v1', created_at: '2026-10-30T10:00:00Z',
  pathways: [
    { id: 'pw1', rank: 1, name: 'Visto de trabalho', eligibility: 'likely', summary: 'Entrar para procurar emprego.', requirements: ['Passaporte válido'], steps: ['Marcar no consulado'], risks: ['Prazos longos'], estimated_cost: null, estimated_timeline: null, source_ids: [] },
    { id: 'pw2', rank: 2, name: 'Visto D7', eligibility: 'possible', summary: 'Rendimentos passivos.', requirements: [], steps: [], risks: [], estimated_cost: null, estimated_timeline: null, source_ids: [] },
  ],
  sources: [],
});

describe('the assessment: the summary and its routes as rows, a screen per route', () => {
  beforeEach(() => { assessment.latest = record(); });

  it('shows the routes as rows under one heading, the likely one with the blue badge', async () => {
    await renderAt('/assessment', <AssessmentPage />);
    expect(barTitle()).toBe('assessTitle');
    expect(headings()).toEqual(['assessPathways', 'assessNextActions']);
    expect(rowLabels()).toContain('1. Visto de trabalho');
    expect(host.querySelectorAll('.ui-list-badge').length).toBe(1);
  });

  it('opens a route on its own screen — its lists under their headings — and Back returns to the list', async () => {
    await renderAt('/assessment?section=pw1', <AssessmentPage />);
    expect(barTitle()).toBe('assessPathways');
    expect(headings()).toEqual(['assessRequirements', 'assessSteps', 'assessRisks']);
    click(back());
    expect(headings()).toEqual(['assessPathways', 'assessNextActions']);
  });

  it('opens the form for another assessment on its own screen, and ignores a route that is not in the assessment', async () => {
    await renderAt('/assessment?section=new', <AssessmentPage />);
    expect(barTitle()).toBe('assessNewAssessment');
    expect(host.querySelector('form')).not.toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    await renderAt('/assessment?section=not-a-route', <AssessmentPage />);
    expect(barTitle()).toBe('assessTitle');
    expect(host.querySelector('form')).toBeNull();
  });

  it('without a stored assessment the form is the page', async () => {
    assessment.latest = null;
    await renderAt('/assessment', <AssessmentPage />);
    expect(host.querySelector('form')).not.toBeNull();
    expect(barTitle()).toBe('assessTitle');
  });
});
