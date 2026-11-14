// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://business.immitrip.com/panfilo" }
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const ORG = '33333333-3333-4333-8333-333333333333';
const JOB = '66666666-6666-4666-8666-666666666666';

vi.mock('../../panfiloChat/PanfiloFace', () => ({ PanfiloFace: () => null }));
vi.mock('../BusinessContext', () => ({
  useBusiness: () => ({
    organization: { id: ORG, name: 'A Travel', verification_status: 'VERIFIED', role: 'OWNER' },
    bootstrap: { access: { is_staff: false } },
    can: () => true,
  }),
  useRpc: () => ({ data: null, error: null, loading: false, reload: () => {} }),
}));

const STATUS_OPEN = {
  enabled: true, can_use: true, planned: true, can_buy: true, pending_request: null,
  packs: [{ code: 'starter', name: 'Starter', credits: 2500, price_cents: 500, currency: 'USD' }],
  usage: {
    plan: { code: 'visa', name: 'VISA', session_window_hours: 5, session_limit: 300, weekly_limit: 2500, weekly_advanced_limit: 250 },
    session: { used: 30, limit: 300, remaining: 270, percent: 10, resets_at: '2026-11-06T18:00:00Z' },
    week: { used: 30, limit: 2500, remaining: 2470, percent: 1, resets_at: '2026-11-09T00:00:00Z' },
    advanced: { used: 0, limit: 250, remaining: 250, percent: 0, resets_at: '2026-11-09T00:00:00Z' },
    credits: { balance: 0 },
  },
};

let root: Root | null = null;
let container: HTMLDivElement | null = null;
const requests: Array<{ url: string; body: any }> = [];
let routes: Record<string, (body: any) => Response> = {};

function sse(events: unknown[]): Response {
  return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

beforeAll(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = () => {};
  const [{ setActiveBusinessLanguage }, { default: en }] = await Promise.all([import('../i18n/runtime'), import('../i18n/en')]);
  setActiveBusinessLanguage('en', en);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    requests.push({ url, body });
    const route = routes[url];
    if (!route) throw new Error(`unexpected ${url}`);
    return route(body);
  }));
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
  requests.length = 0;
  routes = {};
});

async function render() {
  const { PanfiloPage } = await import('./PanfiloPage');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(createElement(MemoryRouter, { initialEntries: ['/panfilo'] }, createElement(PanfiloPage)));
  });
}

const text = () => container!.textContent ?? '';

describe('Panfilo.ai for business, the page', () => {
  it('says why it is closed, without a chat', async () => {
    routes['/api/biz/panfilo/conversation'] = () => Response.json({ data: { status: { ...STATUS_OPEN, planned: false }, conversation: null, available: true } });
    await render();
    await vi.waitFor(() => expect(text()).toContain('comes with the organization’s plan'));
    expect(container!.querySelector('[data-testid="business-panfilo-chat"]')).toBeNull();
    expect(container!.querySelector('a[href="/plan"]')).not.toBeNull();
  });

  it('streams an answer, keeps only the organization’s own links, and saves a draft only on confirm', async () => {
    routes['/api/biz/panfilo/conversation'] = () => Response.json({ data: { status: STATUS_OPEN, conversation: null, available: true } });
    routes['/api/biz/panfilo/turn'] = () => sse([
      { type: 'start', conversationId: 'c1', userMessageId: 'u1', assistantMessageId: 'a1' },
      { type: 'proposals', items: [{ tool: 'save_job_draft', summary: 'Save the job “Tour guide” as a draft in Jobs (it is not published)', token: '1800000000000.abc', expiresAt: Date.now() + 600_000, args: { title: 'Tour guide', description: 'Guide groups of travellers around Lisbon in English and Portuguese.', employment_type: 'FULL_TIME', workplace: 'ONSITE', country_code: 'PT' } }] },
      { type: 'delta', text: `Here is the ad. See [your open job](/jobs/${JOB}) and [elsewhere](https://evil.example).` },
      { type: 'done', conversationId: 'c1', userMessageId: 'u1', assistantMessageId: 'a1', usage: { ...STATUS_OPEN.usage, session: { ...STATUS_OPEN.usage.session, percent: 12 } } },
    ]);
    routes['/api/biz/panfilo/tool'] = () => Response.json({ data: { status: 'ok', name: 'save_job_draft', kind: 'write', result: { id: JOB, status: 'DRAFT', link: `/jobs/${JOB}/edit` } } });
    await render();
    await vi.waitFor(() => expect(text()).toContain('We’re Panfilo.ai for business'));
    expect(container!.querySelector('[data-testid="biz-panfilo-suggestions"]')).not.toBeNull();

    const suggestion = [...container!.querySelectorAll('button')].find((button) => button.textContent === 'Write a job ad for a bilingual tour guide')!;
    await act(async () => { suggestion.click(); });
    await vi.waitFor(() => expect(text()).toContain('Here is the ad.'));
    // After the first turn, guide chips stay above the composer so the member can pick another ask.
    expect(container!.querySelector('[data-testid="biz-panfilo-suggestions-composer"]')).not.toBeNull();
    expect(container!.querySelector('[data-testid="biz-panfilo-suggestions"]')).toBeNull();

    const turn = requests.find((request) => request.url === '/api/biz/panfilo/turn')!;
    expect(turn.body).toMatchObject({ org_id: ORG, message: 'Write a job ad for a bilingual tour guide', language: 'en' });
    expect(typeof turn.body.clientMessageId).toBe('string');
    const hrefs = [...container!.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(`/jobs/${JOB}`);
    expect(hrefs.some((href) => href?.includes('evil.example'))).toBe(false);
    expect(container!.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('12');

    // Nothing is saved until the member confirms the card.
    expect(requests.some((request) => request.url === '/api/biz/panfilo/tool')).toBe(false);
    expect(container!.querySelector('[data-testid="panfilo-proposal"]')).not.toBeNull();
    // After confirm, Panfilo continues with a follow-up turn (next step / next card).
    let turnCalls = 0;
    routes['/api/biz/panfilo/turn'] = () => {
      turnCalls += 1;
      return sse([
        { type: 'start', conversationId: 'c1', userMessageId: `u-cont-${turnCalls}`, assistantMessageId: `a-cont-${turnCalls}` },
        { type: 'delta', text: 'Next we prepare the creative — confirm the card when it appears.' },
        { type: 'done', conversationId: 'c1', userMessageId: `u-cont-${turnCalls}`, assistantMessageId: `a-cont-${turnCalls}`, usage: STATUS_OPEN.usage },
      ]);
    };
    const save = [...container!.querySelectorAll('button')].find((button) => button.textContent?.includes('Save draft'))!;
    await act(async () => { save.click(); });
    await vi.waitFor(() => expect(text()).toContain('Saved as a draft.'));
    const tool = requests.find((request) => request.url === '/api/biz/panfilo/tool')!;
    expect(tool.body).toMatchObject({ org_id: ORG, tool: 'save_job_draft', confirmToken: '1800000000000.abc' });
    expect(container!.querySelector(`a[href="/jobs/${JOB}/edit"]`)).not.toBeNull();
    await vi.waitFor(() => expect(text()).toContain('Next we prepare the creative'));
    const continueTurn = [...requests].reverse().find((request) => request.url === '/api/biz/panfilo/turn' && typeof request.body?.message === 'string' && /confirmed|Confirm/i.test(request.body.message));
    expect(continueTurn?.body?.message).toMatch(/I confirmed:.*Tour guide|Save the job/i);
  });

  it('redraws a stored campaign draft card from the conversation (reload)', async () => {
    routes['/api/biz/panfilo/conversation'] = () => Response.json({
      data: {
        status: STATUS_OPEN,
        conversation: {
          id: 'c1',
          kind: 'biz_x',
          messages: [{
            id: 'a-campaign',
            role: 'assistant',
            content: 'Há um cartão à espera da sua confirmação.',
            proposals: [{
              tool: 'save_campaign_draft',
              summary: 'Save the campaign «Viva a VIDA NO EXTERIOR!» as a draft',
              token: '1800000000000.camp',
              expiresAt: Date.now() + 600_000,
              args: { name: 'Viva a VIDA NO EXTERIOR!', objective: 'traffic', budget_cents: 200, account_id: '00000000-0000-4000-8000-0000000000aa' },
            }],
          }],
        },
        available: true,
      },
    });
    await render();
    await vi.waitFor(() => expect(text()).toContain('Há um cartão à espera'));
    expect(container!.querySelector('[data-testid="panfilo-proposal"]')).not.toBeNull();
    expect(text()).toContain('Viva a VIDA NO EXTERIOR!');
    expect([...container!.querySelectorAll('button')].some((button) => button.textContent?.includes('Save draft'))).toBe(true);
  });

  it('shows the organization’s limit with the way to credits, and keeps the question to send again', async () => {
    routes['/api/biz/panfilo/conversation'] = () => Response.json({ data: { status: STATUS_OPEN, conversation: { id: 'c1', kind: 'biz_x', messages: [{ id: 'm1', role: 'assistant', content: 'Hello!' }] }, available: true } });
    routes['/api/biz/panfilo/turn'] = () => Response.json({
      error: 'The Panfilo.ai allowance of this organization is used up.',
      limit: { type: 'week', resetsAt: '2026-11-09T00:00:00Z', planName: 'VISA', cost: 3, balance: 0 },
    }, { status: 429 });
    await render();
    await vi.waitFor(() => expect(text()).toContain('Hello!'));
    const field = container!.querySelector('textarea')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(field, 'Weekly report please');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const send = container!.querySelector('button.pf-send') as HTMLButtonElement;
    await act(async () => { send.click(); });
    await vi.waitFor(() => expect(text()).toContain('used this week’s Panfilo.ai allowance'));
    expect(text()).toContain('Weekly report please');
    expect([...container!.querySelectorAll('button')].some((button) => button.textContent === 'Usage and credits')).toBe(true);
  });
});
