// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CASE_PANEL_PROFILE_FIELDS } from './casePanelDossier';
import { CASE_PANEL_DEV_EMPLOYEE, casePanelDevFixture } from './casePanelDevFixture';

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

async function mount() {
  const { CaseJourneyDashboard } = await import('./CaseJourneyDashboard');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(createElement(CaseJourneyDashboard, {
      dashboard: casePanelDevFixture(),
      employee: CASE_PANEL_DEV_EMPLOYEE as never,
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
    expect(rootEl!.getAttribute('data-layout')).toBe('standalone');
    expect(container!.textContent).toContain('Ana Silva');
    expect(container!.textContent).toContain('Tools');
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

  it('embedded layout omits the page title, name row and route repeat', async () => {
    const { CaseJourneyDashboard } = await import('./CaseJourneyDashboard');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(createElement(CaseJourneyDashboard, {
        dashboard: casePanelDevFixture(),
        employee: CASE_PANEL_DEV_EMPLOYEE as never,
        layout: 'embedded',
      }));
    });
    const rootEl = container!.querySelector('[data-testid="case-journey-dashboard"]');
    expect(rootEl!.getAttribute('data-layout')).toBe('embedded');
    expect(container!.querySelector('.biz-journey-page-title')).toBeNull();
    expect(container!.querySelector('.biz-journey-name')).toBeNull();
    expect(container!.querySelector('.biz-journey-avatar')).toBeNull();
    // Planning CTA lives once in the planning-stage block, not as a second identity row.
    expect(container!.querySelector('[data-testid="case-panel-has-plans"]')).not.toBeNull();
    expect(container!.textContent).toContain('Profile readiness for AI');
    expect(container!.textContent).toContain('Process — start to arrival');
    expect(container!.textContent).toContain('Tools');
  });

  it('opens planning dossier with every profile field', async () => {
    await mount();
    click('Planning');
    expect(container!.querySelector('[data-testid="case-panel-planning"]')).not.toBeNull();
    expect(container!.querySelector('[data-testid="case-panel-planning-paper"]')).not.toBeNull();
    expect(container!.textContent).toContain('Emigration plan');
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
    expect(container!.querySelector('[data-testid="case-panel-documents-level-1"]')).not.toBeNull();
    expect(container!.textContent).toContain('Passport');
    expect(container!.textContent).toContain('Level 1 progress');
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

  it('omits Programs from the tools list and shows shared prep guide without chat', async () => {
    await mount();
    expect(container!.textContent).not.toContain('Programs');
    click('Interview prep');
    expect(container!.querySelector('[data-testid="case-panel-prep"]')).not.toBeNull();
    expect(container!.querySelector('[data-testid="case-panel-prep-guide"]')).not.toBeNull();
    expect(container!.textContent).toContain('Practice purpose answers');
    expect(container!.textContent).not.toContain('Interview simulator');
  });
});
