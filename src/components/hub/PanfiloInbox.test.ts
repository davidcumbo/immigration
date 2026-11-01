// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanfiloInboxItem, PanfiloInboxPage } from '../../lib/panfiloHub';

const harness = vi.hoisted(() => ({
  fetchPanfiloInbox: vi.fn(),
  invalidateScheduling: vi.fn(async () => undefined),
  addToast: vi.fn(),
}));

const COPY: Record<string, string> = vi.hoisted(() => ({ panfiloCapacityUsed: '{used} of {max}' }));

vi.mock('../../lib/supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => COPY[key] ?? key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('../../lib/ToastContext', () => ({ useToast: () => ({ addToast: harness.addToast }) }));
vi.mock('../../lib/bookings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/bookings')>()),
  invalidateScheduling: harness.invalidateScheduling,
}));
vi.mock('../../lib/panfiloHub', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/panfiloHub')>()),
  fetchPanfiloInbox: harness.fetchPanfiloInbox,
}));

import { PanfiloInbox } from './PanfiloInbox';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function item(ref: string, overrides: Partial<PanfiloInboxItem> = {}): PanfiloInboxItem {
  return {
    recipientId: `r-${ref}`,
    requestRef: ref,
    status: 'sent',
    caseType: 'no_listed_service',
    helpKind: 'consultant',
    countryCode: 'FR',
    language: 'fr',
    modeWanted: 'standard',
    timeWindow: 'flexible',
    comparison: false,
    sensitive: false,
    title: `Pedido ${ref}`,
    translatedFrom: null,
    titleOriginal: null,
    createdAt: '2026-10-30T09:00:00+00:00',
    answerDueAt: '2026-11-01T09:00:00+00:00',
    seenAt: null,
    answeredAt: null,
    closedAt: null,
    adj: null,
    quote: null,
    ...overrides,
  };
}

function page(items: PanfiloInboxItem[], overrides: Partial<PanfiloInboxPage> = {}): PanfiloInboxPage {
  return { items, nextCursor: null, counts: { new: 2, answered: 1 }, capacity: { used: 1, max: 5 }, ...overrides };
}

const seen = { search: '' };
function Probe() {
  seen.search = useLocation().search;
  return null;
}

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
const onOpenCount = vi.fn();

async function settle() {
  for (let turn = 0; turn < 5; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function renderAt(path: string, requestsOpen = true) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  act(() => root!.render(React.createElement(QueryClientProvider, { client },
    React.createElement(MemoryRouter, { initialEntries: [path] },
      React.createElement(PanfiloInbox, { requestsOpen, onOpenCount }),
      React.createElement(Probe)))));
  await settle();
}

const text = () => host!.textContent ?? '';
const tab = (label: string) => Array.from(host!.querySelectorAll<HTMLElement>('[role="tab"]')).find((node) => node.textContent?.startsWith(label));
const viewsRequested = () => harness.fetchPanfiloInbox.mock.calls.map(([view, cursor]) => `${view}:${cursor ?? ''}`);
function buttonWith(label: string): HTMLButtonElement {
  const button = Array.from(host!.querySelectorAll('button')).find((node) => node.textContent?.trim() === label);
  if (!button) throw new Error(`no button ${label}`);
  return button;
}

beforeEach(() => {
  harness.fetchPanfiloInbox.mockReset();
  onOpenCount.mockReset();
  seen.search = '';
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('the Panfilo.ai inbox', () => {
  it('opens on the new requests, counts them on the tabs, shows the week\'s capacity and reports upward every request still live', async () => {
    harness.fetchPanfiloInbox.mockResolvedValue(page([item('P-AAAAAA'), item('P-BBBBBB')]));
    await renderAt('/dashboard?section=panfilo');
    expect(viewsRequested()).toEqual(['new:']);
    // What waits for an answer is the orange count on its tab; the answered ones are a plain grey figure.
    expect(tab('panfiloInboxTabNew')?.textContent).toBe('panfiloInboxTabNew2');
    expect(tab('panfiloInboxTabNew')?.querySelector('.dash-nav-count')?.textContent).toBe('2');
    expect(tab('panfiloInboxTabAnswered')?.textContent).toBe('panfiloInboxTabAnswered1');
    expect(tab('panfiloInboxTabAnswered')?.querySelector('.dash-chip')?.textContent).toBe('1');
    expect(tab('panfiloInboxTabAnswered')?.querySelector('.dash-nav-count')).toBeNull();
    expect(tab('panfiloInboxTabArchive')?.textContent).toBe('panfiloInboxTabArchive');
    expect(tab('panfiloInboxTabNew')?.getAttribute('aria-selected')).toBe('true');
    expect(tab('panfiloInboxTabArchive')?.getAttribute('aria-selected')).toBe('false');
    // The week's capacity is a meter as well as words.
    const meter = host!.querySelector('[role="progressbar"]');
    expect(meter?.getAttribute('aria-valuenow')).toBe('1');
    expect(meter?.getAttribute('aria-valuemax')).toBe('5');
    // One card per request, in a list.
    expect(host!.querySelectorAll('ul.hubd-requests > li')).toHaveLength(2);
    expect(text()).toContain('1 of 5');
    expect(text()).toContain('Pedido P-AAAAAA');
    expect(text()).toContain('Pedido P-BBBBBB');
    // What switching the mode off would decline (panfilo_recipients_decline_open): the new requests AND the answered ones.
    expect(onOpenCount).toHaveBeenLastCalledWith(3);
  });

  it('lists the requests as rows of ONE card, all closed, each opening in place and independently of the others', async () => {
    harness.fetchPanfiloInbox.mockResolvedValue(page([item('P-AAAAAA'), item('P-BBBBBB')]));
    await renderAt('/dashboard?section=panfilo');
    // One card holds the title, the capacity, the views and the list: no card per request.
    expect(host!.querySelectorAll('.dash-card')).toHaveLength(1);
    expect(host!.querySelector('.dash-card ul.dash-rows.hubd-requests')).not.toBeNull();
    const heads = () => Array.from(host!.querySelectorAll<HTMLButtonElement>('button.hubd-request-head'));
    expect(heads().map((head) => head.getAttribute('aria-expanded'))).toEqual(['false', 'false']);
    expect(heads().map((head) => head.querySelector('.dash-row-title')?.textContent)).toEqual(['panfiloRequestMemberRef', 'panfiloRequestMemberRef']);
    await act(async () => {
      heads()[1].click();
    });
    expect(heads().map((head) => head.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
    // The row names the kind of case and the member's subject without being opened.
    expect(heads()[0].querySelector('.hubd-about')?.textContent).toBe('panfiloRequestCaseNoListedService · Pedido P-AAAAAA');
  });

  it('keeps the load-more button in the card, under the list', async () => {
    harness.fetchPanfiloInbox.mockResolvedValue(page([item('P-AAAAAA')], { nextCursor: 'cursor-2' }));
    await renderAt('/dashboard?section=panfilo');
    const more = host!.querySelector('.dash-card .hubd-more button');
    expect(more?.textContent).toBe('bookingsLoadMore');
    expect(host!.querySelector('ul.hubd-requests')?.compareDocumentPosition(more!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('follows the view in the address, and keeps the Hub section when the view changes', async () => {
    harness.fetchPanfiloInbox.mockResolvedValue(page([], { counts: { new: 0, answered: 0 } }));
    await renderAt('/dashboard?section=panfilo&view=archive');
    expect(viewsRequested()).toEqual(['archive:']);
    expect(text()).toContain('panfiloInboxEmptyArchiveDesc');
    await act(async () => {
      tab('panfiloInboxTabAnswered')?.click();
    });
    await settle();
    expect(seen.search).toContain('section=panfilo');
    expect(seen.search).toContain('view=answered');
    expect(viewsRequested()).toContain('answered:');
    expect(text()).toContain('panfiloInboxEmptyAnsweredDesc');
  });

  it('an empty inbox says requests have not opened yet, or that none wait, as the platform stands', async () => {
    harness.fetchPanfiloInbox.mockResolvedValue(page([], { counts: { new: 0, answered: 0 } }));
    await renderAt('/dashboard?section=panfilo', false);
    expect(text()).toContain('panfiloInboxEmptyTitle');
    expect(text()).toContain('panfiloInboxEmptyDesc');
    expect(text()).not.toContain('panfiloInboxEmptyNewDesc');
    act(() => root?.unmount());
    host?.remove();
    await renderAt('/dashboard?section=panfilo', true);
    expect(text()).toContain('panfiloInboxEmptyNewDesc');
    expect(onOpenCount).toHaveBeenLastCalledWith(0);
  });

  it('says in red when the inbox cannot be read', async () => {
    harness.fetchPanfiloInbox.mockRejectedValue(new Error('down'));
    await renderAt('/dashboard?section=panfilo');
    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('hubLoadError');
    expect(alert?.className).toContain('text-error');
    expect(text()).not.toContain('panfiloInboxEmptyTitle');
  });

  it('shows a placeholder while the first page is read, and no empty state before it answered', async () => {
    harness.fetchPanfiloInbox.mockReturnValue(new Promise(() => undefined));
    await renderAt('/dashboard?section=panfilo');
    expect(host!.querySelector('.dash-skeleton')).not.toBeNull();
    expect(text()).not.toContain('panfiloInboxEmptyTitle');
    expect(host!.querySelector('[role="progressbar"]')).toBeNull();
    expect(onOpenCount).not.toHaveBeenCalled();
  });

  it('loads the next page from the cursor the last page gave', async () => {
    harness.fetchPanfiloInbox.mockResolvedValueOnce(page([item('P-AAAAAA')], { nextCursor: 'cursor-2' }));
    harness.fetchPanfiloInbox.mockResolvedValueOnce(page([item('P-CCCCCC')]));
    await renderAt('/dashboard?section=panfilo');
    await act(async () => {
      buttonWith('bookingsLoadMore').click();
    });
    await settle();
    expect(viewsRequested()).toEqual(['new:', 'new:cursor-2']);
    expect(text()).toContain('Pedido P-CCCCCC');
  });
});
