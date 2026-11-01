// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

const mocks = vi.hoisted(() => ({
  requests: [] as unknown[],
  insert: vi.fn(),
  getUser: vi.fn(),
  addToast: vi.fn(),
}));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, translateValue: (value: string) => value, language: 'pt' }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: mocks.addToast }) }));
vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: { getUser: mocks.getUser },
    from: () => ({
      select: () => ({ eq: () => ({ order: async () => ({ data: mocks.requests, error: null }) }) }),
      insert: mocks.insert,
    }),
  },
}));

import { InteractiveMenu, type InteractiveMenuData } from './InteractiveMenu';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const menu = (): InteractiveMenuData => ({
  business_id: 'b1',
  description: 'Acompanhamento humano e transparente.',
  color: '#2563eb',
  checklist: ['Passaporte válido', 'Fotografias'],
  immigrationFeatures: {
    showTimeline: true,
    requiredDocumentsHelper: true,
    embassyLinks: [{ label: 'Portal AIMA', url: 'https://aima.gov.pt/pt/inicio' }, { label: 'Perigoso', url: 'javascript:alert(1)' }],
  },
  services: [
    {
      id: 's1', name: 'Consulta de visto', price: 250, currency: 'USD', description: 'Análise do perfil.', time: '30 dias',
      includes: ['Consultoria inicial'], steps: ['Triagem', 'Entrega'], requirements: ['Passaporte'],
    },
    { id: 's2', name: 'Reagrupamento', price: 480, currency: 'EUR', description: 'Processo completo.', time: '', includes: [], steps: [], requirements: [] },
  ],
  packages: [
    { id: 'p1', name: 'Consultoria', price: 100, currency: 'USD', type: 'basic', benefits: ['Análise de perfil'], description: 'Orientação', focus: 'Inteligência' },
    { id: 'p2', name: 'Mentoria', price: 800, currency: 'USD', type: 'standard', benefits: ['CV local', 'LinkedIn'] },
  ],
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const props = { onBookService: vi.fn(), onTalkToExpert: vi.fn(), onViewReviews: vi.fn(), onContactUser: vi.fn() };
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  Object.values(props).forEach((mock) => mock.mockReset());
  mocks.requests = [];
  mocks.insert.mockReset().mockResolvedValue({ error: null });
  mocks.getUser.mockReset().mockResolvedValue({ data: { user: { id: 'u1' } } });
  mocks.addToast.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

async function render(data: InteractiveMenuData = menu(), extra: { isOwner?: boolean } = {}) {
  await act(async () => { root.render(<InteractiveMenu data={data} currentUserName="Daniel" {...props} {...extra} />); });
}

const wait = (ms = 0) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim();
const click = async (element: Element | null | undefined) => { await act(async () => { (element as HTMLElement).click(); }); };
const button = (label: string, index = 0) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).filter((node) => text(node)?.includes(label))[index];
const labels = () => Array.from(host.querySelectorAll('h2.ui-section-label')).map((node) => text(node));
const serviceRows = () => Array.from(host.querySelectorAll('article.ui-row')).filter((node) => node.querySelector('[aria-expanded]'));
const packageRows = () => Array.from(host.querySelectorAll('article.ui-row')).filter((node) => !node.querySelector('[aria-expanded]'));

describe('the public menu: a stack of cards under labels, items as rows', () => {
  it('draws a section label above each card, in the order a member reads them', async () => {
    await render();
    expect(labels()).toEqual([
      'ourServiceMenu', 'availablePhysicalServices', 'consultingPackages', 'includedInAllServices',
      'buildYourPackage', 'estimatedTotalByCurrency', 'officialPortalsEmbassies',
    ]);
    expect(host.querySelectorAll('h1')).toHaveLength(0);
    expect(host.querySelectorAll('.ui-card').length).toBeGreaterThan(6);
  });

  it('paints the canvas with the owner\'s colour and nothing else with it', async () => {
    await render();
    const canvas = host.firstElementChild as HTMLElement;
    expect(canvas.style.backgroundColor).toBe('rgb(37, 99, 235)');
    const painted = Array.from(host.querySelectorAll<HTMLElement>('[style]')).filter((node) => node.style.backgroundColor || node.style.color);
    expect(painted).toEqual([canvas]);
  });

  it('keeps no palette colour or hand-rolled box in its own markup', () => {
    const source = readSource('src/components/InteractiveMenu.tsx');
    expect(source).not.toMatch(/\b(?:bg|text|border|ring)-(?:blue|amber|red|yellow|slate|gray|zinc)-\d/);
    expect(source).not.toMatch(/rounded-(?:sm|md|lg|xl|2xl)\b/);
    expect(source).not.toMatch(/space-y-/);
  });

  it('lists each service as one row: name, price, description, and the two choices', async () => {
    await render();
    const rows = serviceRows();
    expect(rows).toHaveLength(2);
    expect(text(rows[0].querySelector('.ui-row-title'))).toBe('Consulta de visto');
    expect(text(rows[0].querySelector('.ui-list-value'))).toBe('$ 250');
    expect(text(rows[0].querySelector('.ui-list-desc'))).toBe('Análise do perfil.');
    expect(text(rows[1].querySelector('.ui-list-value'))).toBe('€ 480');
    expect(rows[0].querySelectorAll('button')).toHaveLength(2);
  });

  it('keeps a price whole: the symbol never wraps away from the figure', async () => {
    await render();
    const price = host.querySelector('article.ui-row .ui-list-value > span');
    expect(price?.className).toContain('whitespace-nowrap');
  });

  it('opens a service\'s details in the same row, as plain lists, and closes them again', async () => {
    await render();
    const row = () => serviceRows()[0];
    expect(row().querySelector('ol')).toBeNull();
    await click(row().querySelector('[aria-expanded]'));
    await wait(50);
    expect(row().querySelector('[aria-expanded]')?.getAttribute('aria-expanded')).toBe('true');
    expect(Array.from(row().querySelectorAll('ol li')).map((node) => text(node))).toEqual(['Triagem', 'Entrega']);
    expect(Array.from(row().querySelectorAll('ul li')).map((node) => text(node))).toEqual(['Passaporte', 'Consultoria inicial']);
    expect(text(row())).toContain('30 dias');
    await click(row().querySelector('[aria-expanded]'));
    await wait(600);
    expect(row().querySelector('ol')).toBeNull();
  });

  it('says a service has no deadline yet when none is given', async () => {
    await render();
    await click(serviceRows()[1].querySelector('[aria-expanded]'));
    await wait(50);
    expect(text(serviceRows()[1])).toContain('toDefine');
  });

  it('shows the popular plan\'s badge once, and a plan\'s benefits as checked rows', async () => {
    await render();
    expect(host.querySelectorAll('.ui-list-badge')).toHaveLength(1);
    expect(text(packageRows()[1].querySelector('.ui-list-badge'))).toBe('mostPopular');
    expect(Array.from(packageRows()[1].querySelectorAll('li')).map((node) => text(node))).toEqual(['CV local', 'LinkedIn']);
    expect(text(packageRows()[0])).toContain('"Orientação"');
    expect(text(packageRows()[0])).toContain('focus: Inteligência');
  });

  it('leaves out the sections that have nothing in them', async () => {
    await render({ ...menu(), services: [], packages: [], checklist: [], immigrationFeatures: { showTimeline: false, requiredDocumentsHelper: false, embassyLinks: [] } });
    expect(labels()).toEqual(['ourServiceMenu']);
  });
});

describe('choosing, and asking for the service', () => {
  it('marks the chosen service and shows the selection with the sum once a plan is chosen too', async () => {
    await render();
    expect(host.querySelector('.sticky')).toBeNull();
    await click(serviceRows()[0].querySelectorAll('button')[1]);
    expect(serviceRows()[0].querySelectorAll('button')[1].getAttribute('aria-pressed')).toBe('true');
    expect(text(serviceRows()[0].querySelector('.ui-list-badge'))).toBe('selected');
    await click(packageRows()[1].querySelector('button'));
    await wait(50);
    const summary = host.querySelector('.sticky');
    expect(text(summary)).toContain('Consulta de visto');
    expect(text(summary)).toContain('Daniel');
    expect(text(summary)).toContain('Mentoria');
    expect(text(summary)).toContain(`$ ${(1050).toLocaleString()}`);
    expect(packageRows()[1].querySelector('button')?.className).toContain('ui-pill--primary');
  });

  it('sends the request through the table, then says so and clears the choice', async () => {
    await render();
    await click(serviceRows()[0].querySelectorAll('button')[1]);
    await click(packageRows()[1].querySelector('button'));
    await wait(50);
    await click(button('confirmAndSendOrder'));
    await wait(700);
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      business_id: 'b1', user_id: 'u1', service_id: 's1', package_id: 'p2', custom_service_ids: [], total_price: 1050, currency: 'USD', status: 'pending',
    }));
    const notice = host.querySelector('[role="status"]');
    expect(text(notice)).toContain('serviceRequestSuccess');
    expect(host.querySelector('.sticky')).toBeNull();
    await click(notice!.querySelector('button[aria-label="close"]'));
    expect(host.querySelector('[role="status"]')).toBeNull();
  });

  it('builds a package from several services and totals them by currency', async () => {
    await render();
    const picks = Array.from(host.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]'));
    expect(picks.map((pick) => pick.getAttribute('aria-checked'))).toEqual(['false', 'false']);
    await click(picks[0]);
    await click(picks[1]);
    expect(picks.map((pick) => pick.getAttribute('aria-checked'))).toEqual(['true', 'true']);
    const totals = Array.from(host.querySelectorAll('.ui-row')).filter((node) => node.querySelector('.ui-list-value') && /^[$€] (USD|EUR)/.test(text(node.querySelector('.ui-row-title')) ?? ''));
    expect(totals.map((node) => [text(node.querySelector('.ui-row-title')), text(node.querySelector('.ui-list-value'))])).toEqual([['$ USD', '250'], ['€ EUR', '480']]);
    await click(picks[0]);
    expect(picks[0].getAttribute('aria-checked')).toBe('false');
  });

  it('turns the general request into a message when nothing is chosen', async () => {
    await render();
    await click(button('requestService'));
    expect(props.onBookService).toHaveBeenCalledWith('generalRequest');
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('opens the reviews from the closing card', async () => {
    await render();
    await click(button('viewReviews'));
    expect(props.onViewReviews).toHaveBeenCalledTimes(1);
  });
});

describe('the official links', () => {
  it('lists them as rows, and never gives an unsafe address an href', async () => {
    await render();
    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>('nav.ui-card a.ui-list-row'));
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute('href')).toBe('https://aima.gov.pt/pt/inicio');
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
    expect(text(links[0].querySelector('.ui-list-desc'))).toBe('aima.gov.pt');
    expect(links[1].hasAttribute('href')).toBe(false);
  });
});

describe('the owner\'s view', () => {
  const tabs = () => Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));

  it('has no tabs for a visitor, and a Menu | Requests switch for the owner', async () => {
    await render();
    expect(tabs()).toHaveLength(0);
    act(() => root.unmount());
    root = createRoot(host);
    await render(menu(), { isOwner: true });
    expect(tabs().map((tab) => [text(tab), tab.getAttribute('aria-selected')])).toEqual([['menu', 'true'], ['requests', 'false']]);
  });

  it('lists the requests as rows with their client, date, what was asked and the contact action', async () => {
    mocks.requests = [
      { id: 'r1', user_id: 'c1', service_id: 's1', package_id: 'p2', custom_service_ids: [], total_price: 1050, currency: 'USD', status: 'pending', created_at: '2026-10-30T10:00:00Z', user: { full_name: 'Ana Ferreira' } },
      { id: 'r2', user_id: 'c2', service_id: null, package_id: 'p1', custom_service_ids: ['s1', 's2'], total_price: 830, currency: 'USD', status: 'viewed', created_at: '2026-10-29T10:00:00Z', user: null },
    ];
    await render(menu(), { isOwner: true });
    await click(tabs()[1]);
    await wait(700);
    expect(tabs()[0].getAttribute('aria-selected')).toBe('false');
    expect(text(tabs()[1])).toBe('requests · 2');
    const rows = Array.from(host.querySelectorAll('ul.ui-card > li.ui-row')).filter((node) => node.querySelector('.ui-row-thumb'));
    expect(rows).toHaveLength(2);
    expect(text(rows[0].querySelector('.ui-row-title'))).toBe('Ana Ferreira');
    expect(text(rows[0].querySelector('.ui-row-thumb'))).toBe('A');
    expect(text(rows[0])).toContain('Consulta de visto · Mentoria');
    expect(text(rows[0].querySelector('.ui-list-value'))).toBe(`$ ${(1050).toLocaleString()}`);
    expect(text(rows[1].querySelector('.ui-row-title'))).toBe('identifiedUser');
    expect(text(rows[1])).toContain('Consulta de visto, Reagrupamento · Consultoria');
    await click(rows[0].querySelector('button'));
    expect(props.onContactUser).toHaveBeenCalledWith('c1', 'Ana Ferreira');
  });

  it('tells the owner when nothing has come in, and goes back to the menu from there', async () => {
    await render(menu(), { isOwner: true });
    await click(tabs()[1]);
    await wait(700);
    expect(text(host.querySelector('.ui-empty'))).toContain('noRequestsReceived');
    await click(button('backToMainMenu'));
    await wait(700);
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    expect(labels()[0]).toBe('ourServiceMenu');
  });

  it('falls back to a toast when the page gives no way to open a conversation', async () => {
    mocks.requests = [{ id: 'r1', user_id: 'c1', service_id: 's1', package_id: 'p2', custom_service_ids: [], total_price: 10, currency: 'USD', status: 'pending', created_at: '2026-10-30T10:00:00Z', user: { full_name: 'Ana' } }];
    await act(async () => { root.render(<InteractiveMenu data={menu()} isOwner onBookService={vi.fn()} onTalkToExpert={vi.fn()} onViewReviews={vi.fn()} />); });
    await click(tabs()[1]);
    await wait(700);
    await click(host.querySelector('ul.ui-card li button'));
    expect(mocks.addToast).toHaveBeenCalledWith('startingContactWith Ana...', 'info');
  });
});
