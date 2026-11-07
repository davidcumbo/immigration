// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://business.immitrip.com/" }
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * HIMMIH Business staff — the plan and Panfilo.ai credit queues show each request's transfer evidence, and "Ver no mapa"
 * opens OpenStreetMap at the recorded point (here a south-west one, read from the reference itself).
 */
const REFERENCE = 'HB-AB12CD-ANA-LOPES-20261106153045S235505W0466333';
const CREDITS_REFERENCE = 'HC-EF34GH-ANA-LOPES-20261106153045';
const MAP = 'https://www.openstreetmap.org/?mlat=-23.5505&mlon=-46.6333#map=17/-23.5505/-46.6333';
const data = vi.hoisted(() => ({ value: null as unknown }));
const api = vi.hoisted(() => ({ adminTransferEvidence: vi.fn(async () => [] as unknown[]) }));

vi.mock('./BusinessContext', () => ({
  useRpc: () => ({ data: data.value, error: null, loading: false, reload: () => undefined }),
  useBusiness: () => ({ bootstrap: null, organization: null }),
}));
vi.mock('./api', async () => ({ ...(await vi.importActual<typeof import('./api')>('./api')), adminTransferEvidence: api.adminTransferEvidence }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let host: HTMLDivElement;
let root: Root;
const opened: unknown[][] = [];

beforeAll(async () => {
  const [{ setActiveBusinessLanguage }, { default: en }] = await Promise.all([import('./i18n/runtime'), import('./i18n/en')]);
  setActiveBusinessLanguage('en', en);
});
beforeEach(() => {
  opened.length = 0;
  vi.stubGlobal('open', (...args: unknown[]) => { opened.push(args); return {}; });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

async function render(component: unknown) {
  await act(async () => { root.render(createElement(component as never)); });
  for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

function expectMap(panel: Element | null | undefined) {
  const map = panel?.querySelector('[data-testid="evidence-map"]') as HTMLAnchorElement;
  expect(map.getAttribute('href')).toBe(MAP);
  expect(map.getAttribute('target')).toBe('_blank');
  expect(map.getAttribute('rel')).toBe('noopener noreferrer');
  act(() => map.click());
  expect(opened).toEqual([[MAP, '_blank', 'noopener,noreferrer']]);
}

describe('HIMMIH Business staff queues', () => {
  it('the plan requests: the evidence, and "View on map" opens the recorded point', async () => {
    data.value = {
      can_change: true, settings: { trial_days: 0, trial_plan_code: 'trip', launched_at: null, enabled: true }, plans: [], payments: [], organizations: [],
      requests: [{ id: 'r1', organization_id: 'o1', organization_name: 'Acme', country_code: 'PT', plan_code: 'trip', plan_name: 'Trip', duration_months: 6,
        amount_cents: 14900, currency: 'USD', reference: REFERENCE, status: 'pending', created_at: '2026-11-06T15:30:45Z', requested_by: 'Ana' }],
    };
    const { AdminPlans } = await import('./plans/AdminPlans');
    await render(AdminPlans);
    expect(api.adminTransferEvidence).toHaveBeenCalledWith([REFERENCE]);
    // Collapsed: the row, its chips and the actions; opened: the panel.
    expect(host.querySelector('[data-testid="transfer-evidence"]')).toBeNull();
    expect(host.querySelector('[data-testid="chip-location"]')?.textContent).toContain('✓');
    expect(host.textContent).toContain('Approve');
    const toggle = host.querySelector('button.te-item-toggle') as HTMLButtonElement;
    act(() => toggle.click());
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const panel = host.querySelector('[data-testid="transfer-evidence"]');
    expect(panel?.textContent).toContain('-23.5505, -46.6333');
    expect(panel?.textContent).toContain('No selfie');
    expectMap(panel);
  });

  it('the Panfilo.ai credit requests: no location, "No location" and no button', async () => {
    data.value = {
      can_change: true, enabled: true, packs: [], caps: [], plans: [], purchases: [],
      requests: [{ id: 'c1', organization_name: 'Acme', pack_name: 'Small', credits: 5000, amount_cents: 900, reference: CREDITS_REFERENCE, created_at: '2026-11-06T15:30:45Z', requested_by: null }],
    };
    const { AdminPanfilo } = await import('./panfilo/AdminPanfilo');
    await render(AdminPanfilo);
    expect(host.querySelector('[data-testid="chip-location"]')?.textContent).toContain('—');
    act(() => (host.querySelector('button.te-item-toggle') as HTMLButtonElement).click());
    const panel = host.querySelector('[data-testid="transfer-evidence"]');
    expect(panel?.textContent).toContain('No location');
    expect(panel?.querySelector('[data-testid="evidence-map"]')).toBeNull();
  });
});
