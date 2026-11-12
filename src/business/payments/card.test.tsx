// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://business.immitrip.com/plan" }
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PENDING_CHECKOUT_STORAGE_KEY } from '../../lib/paymentReturn';

const ORG = '33333333-3333-4333-8333-333333333333';
const CHECKOUT = '44444444-4444-4444-8444-444444444444';
const HOSTED = 'https://checkout.handypay.me/c/pay/cs_test_abcdef123456';

const navigate = vi.fn((_url: unknown) => true);
vi.mock('../../lib/navigateToCheckout', () => ({ navigateToCheckout: (url: unknown) => navigate(url) }));
const reloads = { overview: 0, plan: 0 };
let overview: Record<string, unknown> = {};
vi.mock('../BusinessContext', () => ({
  useBusiness: () => ({
    organization: { id: ORG, name: 'A Travel', verification_status: 'VERIFIED', role: 'OWNER' },
    bootstrap: { access: { is_staff: false } },
    can: () => true,
    reloadPlan: () => { reloads.plan += 1; },
  }),
  useRpc: () => ({ data: overview, error: null, loading: false, reload: () => { reloads.overview += 1; } }),
}));

const PLANS = [
  { code: 'passaport', name: 'Passaport', duration_months: 1, price_cents: 2900, currency: 'USD', max_members: 10, max_open_jobs: 10, includes_talents: true, includes_panfilo: true, featured: false },
  { code: 'trip', name: 'Trip', duration_months: 6, price_cents: 14900, currency: 'USD', max_members: 10, max_open_jobs: 10, includes_talents: true, includes_panfilo: true, featured: true },
];
const OVERVIEW = {
  enabled: true, status: 'trial', plan_code: 'passaport', plan_name: 'Passaport', trial_started_at: null, trial_ends_at: null, paid_until: null,
  active_until: '2026-12-06T00:00:00Z', trial_used: true, trial_days: 30, limits: null, can_buy: true,
  usage: { members: 1, pending_invitations: 0, open_jobs: 0 }, plans: PLANS, pending_request: null, last_request: null, payments: [],
};
const PANFILO_STATUS = {
  enabled: true, can_use: true, planned: true, can_buy: true, pending_request: null, usage: null,
  packs: [{ code: 'starter', name: 'Starter', credits: 2500, price_cents: 500, currency: 'USD' }, { code: 'growth', name: 'Growth', credits: 10000, price_cents: 1800, currency: 'USD' }],
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;
const requests: Array<{ url: string; method: string; body: any }> = [];
let routes: Record<string, (body: any) => Response> = {};
let shownSearch = '';

function ShowSearch() {
  shownSearch = useLocation().search;
  return null;
}

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const [{ setActiveBusinessLanguage }, { default: en }] = await Promise.all([import('../i18n/runtime'), import('../i18n/en')]);
  setActiveBusinessLanguage('en', en);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    requests.push({ url, method: init?.method ?? 'GET', body });
    const route = routes[url.split('?')[0]];
    if (!route) throw new Error(`unexpected ${url}`);
    return route(body);
  }));
});

beforeEach(() => {
  overview = OVERVIEW;
  sessionStorage.clear();
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  requests.length = 0;
  routes = {};
  navigate.mockClear();
  reloads.overview = 0;
  reloads.plan = 0;
});

async function render(page: 'plan' | 'panfilo', entry: string) {
  const element = page === 'plan'
    ? createElement((await import('../plans/PlanPage')).PlanPage)
    : createElement((await import('../panfilo/PanfiloPage')).PanfiloPage);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(createElement(MemoryRouter, { initialEntries: [entry] }, element, createElement(ShowSearch)));
  });
}

const text = () => container!.textContent ?? '';
const buttons = (label: string) => [...container!.querySelectorAll('button')].filter((button) => button.textContent?.includes(label));
const methods = (purpose: string, items: Record<string, { amount_minor: number; currency: string }>) => () =>
  Response.json({ data: { organization_id: ORG, purpose, card: { open: Object.keys(items).length > 0, items } } });

describe('the Plan page: card beside the bank transfer', () => {
  it('offers the card only for the plans the server opened it for, and asks for this organization', async () => {
    routes['/api/biz/billing/methods'] = methods('business_plan', { trip: { amount_minor: 14900, currency: 'usd' } });
    await render('plan', '/plan');
    await vi.waitFor(() => expect(buttons('Pay by card')).toHaveLength(1));
    expect(requests[0].url).toBe(`/api/biz/billing/methods?org_id=${ORG}&purpose=business_plan`);
    const trip = container!.querySelector('[data-testid="business-plan-trip"]')!;
    expect(trip.textContent).toContain('Pay by card');
    expect(container!.querySelector('[data-testid="business-plan-passaport"]')!.textContent).not.toContain('Pay by card');
    // The transfer stays everywhere, and is the main button where the card is not offered.
    expect(buttons('Pay by bank transfer')).toHaveLength(2);
    expect(text()).toContain('card details never reach HIMMIH TRIP');
  });

  it('a closed card (or a failed answer) leaves today\'s page: the transfer only', async () => {
    routes['/api/biz/billing/methods'] = () => Response.json({ error: 'Server error.' }, { status: 503 });
    await render('plan', '/plan');
    await vi.waitFor(() => expect(requests.some((request) => request.url.startsWith('/api/biz/billing/methods'))).toBe(true));
    expect(buttons('Pay by card')).toHaveLength(0);
    expect(buttons('Pay by bank transfer').every((button) => button.className.includes('biz-btn-primary'))).toBe(true);
  });

  it('does not even ask while a bank transfer is waiting', async () => {
    overview = { ...OVERVIEW, pending_request: { id: 'r1', plan_name: 'Trip', duration_months: 6, amount_cents: 14900, currency: 'USD', reference: 'HB-A-1234', created_at: '2026-11-06T10:00:00Z' } };
    await render('plan', '/plan');
    expect(requests.some((request) => request.url.startsWith('/api/biz/billing/methods'))).toBe(false);
    expect(buttons('Pay by card')).toHaveLength(0);
  });

  it('pays by card: the organization and the code only, remembered before leaving, then the hosted page', async () => {
    routes['/api/biz/billing/methods'] = methods('business_plan', { trip: { amount_minor: 14900, currency: 'usd' } });
    routes['/api/biz/billing/card'] = () => Response.json({ data: { mode: 'hosted', url: HOSTED, checkout_id: CHECKOUT, reused: false } });
    await render('plan', '/plan');
    await vi.waitFor(() => expect(buttons('Pay by card')).toHaveLength(1));
    await act(async () => { buttons('Pay by card')[0].click(); });
    const start = requests.find((request) => request.url === '/api/biz/billing/card')!;
    expect(start.method).toBe('POST');
    expect(start.body).toEqual({ org_id: ORG, purpose: 'business_plan', code: 'trip' });
    expect(navigate).toHaveBeenCalledWith(HOSTED);
    expect(JSON.parse(sessionStorage.getItem(PENDING_CHECKOUT_STORAGE_KEY)!)).toMatchObject({ checkout_id: CHECKOUT, purpose: 'business_plan' });
    expect(buttons('Opening…')).toHaveLength(1);
  });

  it('a refused start is shown in red and leaves every button usable', async () => {
    routes['/api/biz/billing/methods'] = methods('business_plan', { trip: { amount_minor: 14900, currency: 'usd' } });
    routes['/api/biz/billing/card'] = () => Response.json({ error: 'Card payment is not available for this organization.', code: 'card_unavailable' }, { status: 409 });
    await render('plan', '/plan');
    await vi.waitFor(() => expect(buttons('Pay by card')).toHaveLength(1));
    await act(async () => { buttons('Pay by card')[0].click(); });
    await vi.waitFor(() => expect(container!.querySelector('[role="alert"]')?.textContent).toContain('Card payment is not available for this organization.'));
    expect(navigate).not.toHaveBeenCalled();
    expect(buttons('Pay by card')[0].disabled).toBe(false);
  });

  it('back from the hosted page: asks the server, says the plan is active, reloads it and cleans the address', async () => {
    routes['/api/biz/billing/methods'] = methods('business_plan', {});
    routes['/api/biz/billing/confirm'] = () => Response.json({ data: {
      checkout: { id: CHECKOUT, purpose: 'business_plan', state: 'completed', amount_minor: 14900, currency: 'usd', completed_at: '2026-11-06T12:00:00Z', failure_code: null, superseded_request: false },
      settled: true,
    } });
    await render('plan', `/plan?payment=return&checkout=${CHECKOUT}`);
    await vi.waitFor(() => expect(text()).toContain('Payment received. The plan is active.'));
    expect(requests.find((request) => request.url === '/api/biz/billing/confirm')!.body).toEqual({ checkout_id: CHECKOUT });
    expect(reloads.overview).toBe(1);
    expect(reloads.plan).toBe(1);
    expect(shownSearch).toBe('');
  });

  it('a cancel link says nothing was charged', async () => {
    routes['/api/biz/billing/methods'] = methods('business_plan', {});
    routes['/api/biz/billing/confirm'] = () => Response.json({ data: {
      checkout: { id: CHECKOUT, purpose: 'business_plan', state: 'expired', amount_minor: 14900, currency: 'usd', completed_at: null, failure_code: null, superseded_request: false },
      settled: true,
    } });
    await render('plan', `/plan?payment=cancelled&checkout=${CHECKOUT}`);
    await vi.waitFor(() => expect(text()).toContain('Payment cancelled. Nothing was charged.'));
    expect(reloads.plan).toBe(0);
  });

  it('a payment in review is announced, nothing promised', async () => {
    routes['/api/biz/billing/methods'] = methods('business_plan', {});
    routes['/api/biz/billing/confirm'] = () => Response.json({ data: {
      checkout: { id: CHECKOUT, purpose: 'business_plan', state: 'review', amount_minor: 14900, currency: 'usd', completed_at: null, failure_code: null, superseded_request: false },
      settled: true,
    } });
    await render('plan', `/plan?payment=return&checkout=${CHECKOUT}`);
    await vi.waitFor(() => expect(text()).toContain('being checked by the HIMMIH TRIP team'));
    expect(reloads.plan).toBe(0);
  });

  it('a stored credits checkout is left for the Panfilo.ai page', async () => {
    sessionStorage.setItem(PENDING_CHECKOUT_STORAGE_KEY, JSON.stringify({ checkout_id: CHECKOUT, purpose: 'business_credits', savedAt: Date.now() }));
    routes['/api/biz/billing/methods'] = methods('business_plan', {});
    await render('plan', '/plan');
    await vi.waitFor(() => expect(requests.some((request) => request.url.startsWith('/api/biz/billing/methods'))).toBe(true));
    expect(requests.some((request) => request.url === '/api/biz/billing/confirm')).toBe(false);
    expect(sessionStorage.getItem(PENDING_CHECKOUT_STORAGE_KEY)).not.toBeNull();
  });
});

describe('the Panfilo.ai page: credits by card', () => {
  it('offers the card per pack in the credits window, and comes back to say the credits arrived', async () => {
    routes['/api/biz/panfilo/conversation'] = () => Response.json({ data: { status: { ...PANFILO_STATUS, enabled: false }, conversation: null, available: true } });
    routes['/api/biz/billing/confirm'] = () => Response.json({ data: {
      checkout: { id: CHECKOUT, purpose: 'business_credits', state: 'completed', amount_minor: 500, currency: 'usd', completed_at: '2026-11-06T12:00:00Z', failure_code: null, superseded_request: false },
      settled: true,
    } });
    await render('panfilo', `/panfilo?payment=return&checkout=${CHECKOUT}`);
    await vi.waitFor(() => expect(text()).toContain('Payment received. The credits are in the organization’s account.'));
    // The page reloads the allowance once the payment is completed.
    await vi.waitFor(() => expect(requests.filter((request) => request.url === '/api/biz/panfilo/conversation')).toHaveLength(2));
  });

  it('PanfiloCredits: the card button for an open pack, then the hosted page with the credits purpose', async () => {
    routes['/api/biz/billing/methods'] = methods('business_credits', { growth: { amount_minor: 1800, currency: 'usd' } });
    routes['/api/biz/billing/card'] = () => Response.json({ data: { mode: 'hosted', url: HOSTED, checkout_id: CHECKOUT, reused: false } });
    const { PanfiloCredits } = await import('../panfilo/PanfiloCredits');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(createElement(MemoryRouter, null, createElement(PanfiloCredits, {
        open: true, onClose: () => {}, status: PANFILO_STATUS as never, orgId: ORG, verified: true, onChanged: () => {},
      })));
    });
    const dialog = () => document.body;
    await vi.waitFor(() => expect(dialog().querySelector('[data-testid="panfilo-pack-growth"]')?.textContent).toContain('Card'));
    expect(dialog().querySelector('[data-testid="panfilo-pack-starter"]')?.textContent).not.toContain('Card');
    expect(requests[0].url).toBe(`/api/biz/billing/methods?org_id=${ORG}&purpose=business_credits`);
    const card = dialog().querySelector('[data-testid="panfilo-pack-growth"] button[aria-label^="Pay by card"]') as HTMLButtonElement;
    await act(async () => { card.click(); });
    expect(requests.find((request) => request.url === '/api/biz/billing/card')!.body).toEqual({ org_id: ORG, purpose: 'business_credits', code: 'growth' });
    expect(navigate).toHaveBeenCalledWith(HOSTED);
  });
});
