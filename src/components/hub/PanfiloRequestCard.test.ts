// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanfiloInboxItem, PanfiloInboxPage, PanfiloInboxQuote } from '../../lib/panfiloHub';
import { queryKeys } from '../../lib/queryKeys';
import { readSource } from '../../test/readSource';

const harness = vi.hoisted(() => ({
  openPanfiloRequest: vi.fn(),
  keepPanfiloQuote: vi.fn(),
  fetchMyServices: vi.fn(),
  fetchPanfiloSlots: vi.fn(),
  invalidateScheduling: vi.fn(async () => undefined),
  addToast: vi.fn(),
}));

/** Copy the assertions read: every other key comes back as its own name. */
const COPY: Record<string, string> = vi.hoisted(() => ({
  panfiloRequestMemberRef: 'Membro · pedido {ref}',
  panfiloRequestAnswerBy: 'by {date}',
  panfiloRequestTimeLeft: '{time} left',
}));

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
  openPanfiloRequest: harness.openPanfiloRequest,
  keepPanfiloQuote: harness.keepPanfiloQuote,
  fetchPanfiloSlots: harness.fetchPanfiloSlots,
}));
vi.mock('../../lib/serviceCatalog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/serviceCatalog')>()),
  fetchMyServices: harness.fetchMyServices,
}));
vi.mock('../ui/Modal', async () => {
  const React = await import('react');
  return {
    Modal: ({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) =>
      React.createElement('section', { role: 'dialog', 'aria-label': title }, children, React.createElement('footer', null, footer)),
  };
});

import { PanfiloRequestCard } from './PanfiloRequestCard';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const QUOTE: PanfiloInboxQuote = {
  id: 'q1',
  version: 1,
  status: 'active',
  price: 80,
  currency: 'EUR',
  priceIncludesTaxes: true,
  durationMinutes: 60,
  mode: 'video',
  proposedTimes: ['2026-11-03T10:00:00+00:00', '2026-11-04T15:00:00+00:00'],
  timeZone: 'Europe/Lisbon',
  panfiloMayBook: false,
  validityHours: 72,
  validUntil: '2026-11-02T10:00:00+00:00',
  turnaroundValue: 2,
  turnaroundUnit: 'weeks',
  note: 'Posso ver o processo antes. <b>Sem HTML.</b>',
};

function item(overrides: Partial<PanfiloInboxItem> = {}): PanfiloInboxItem {
  return {
    recipientId: 'r1',
    requestRef: 'P-7KQ2AB',
    status: 'sent',
    caseType: 'legal_review',
    helpKind: 'lawyer',
    countryCode: 'PT',
    language: 'pt',
    modeWanted: 'any',
    timeWindow: 'two_weeks',
    comparison: true,
    sensitive: false,
    title: 'Recurso de visto D7',
    translatedFrom: null,
    titleOriginal: null,
    createdAt: '2026-10-30T09:00:00+00:00',
    answerDueAt: new Date(Date.now() + 36 * 3_600_000).toISOString(),
    seenAt: null,
    answeredAt: null,
    closedAt: null,
    adj: null,
    quote: null,
    ...overrides,
  };
}

function page(items: PanfiloInboxItem[]): PanfiloInboxPage {
  return { items, nextCursor: null, counts: { new: items.length, answered: 0 }, capacity: { used: items.length, max: 5 } };
}

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;
let client: QueryClient;

async function settle() {
  for (let turn = 0; turn < 4; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function render(request: PanfiloInboxItem) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  // The inbox page the card was listed in: what an opened request is written back to.
  client.setQueryData<InfiniteData<PanfiloInboxPage, string | null>>(queryKeys.bookings.panfiloInbox('viewer', 'new'), { pages: [page([request])], pageParams: [null] });
  act(() => root!.render(React.createElement(QueryClientProvider, { client },
    React.createElement(PanfiloRequestCard, { item: request, view: 'new' }))));
  await settle();
}

const text = () => host!.textContent ?? '';
const buttonLabels = () => Array.from(host!.querySelectorAll('button')).map((button) => button.textContent?.trim());
function buttonWith(label: string): HTMLButtonElement {
  const button = Array.from(host!.querySelectorAll('button')).find((node) => node.textContent?.trim() === label);
  if (!button) throw new Error(`no button ${label}`);
  return button;
}
async function click(button: HTMLButtonElement) {
  await act(async () => {
    button.click();
  });
  await settle();
}

beforeEach(() => {
  harness.openPanfiloRequest.mockReset();
  harness.keepPanfiloQuote.mockReset();
  harness.fetchMyServices.mockReset();
  harness.fetchPanfiloSlots.mockReset();
  harness.invalidateScheduling.mockClear();
  harness.addToast.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('a Panfilo.ai request on the specialist\'s side', () => {
  it('shows the member only as a pseudonym, says who wrote the text, and lays the case out as facts', async () => {
    await render(item());
    expect(text()).toContain('Membro · pedido P-7KQ2AB');
    expect(text()).toContain('panfiloRequestAiNotice');
    expect(text()).toContain('panfiloRequestStatusSent');
    expect(text()).toContain('Recurso de visto D7');
    expect(text()).toContain('panfiloRequestCaseLegalReview');
    expect(text()).toContain('relocSpecialistKind_lawyer');
    expect(text()).toContain('Portugal');
    expect(text()).toContain('panfiloRequestModeAny');
    expect(text()).toContain('panfiloRequestWindowTwoWeeks');
    expect(text()).toContain('panfiloRequestComparison');
    expect(text()).not.toContain('panfiloRequestSensitive');
    expect(text()).not.toContain('panfiloRequestDocumentNotShared');
    expect(text()).toContain('left');
    expect(text()).toMatch(/\b3[56] h left/);
  });

  it('marks a sensitive case and a document case as such', async () => {
    await render(item({ caseType: 'document_review', sensitive: true, comparison: false }));
    expect(text()).toContain('panfiloRequestSensitive');
    expect(text()).toContain('panfiloRequestDocumentNotShared');
    expect(text()).not.toContain('panfiloRequestComparison');
  });

  it('opens the request on demand: the server marks it seen, and the brief is shown as text, never as HTML or a link', async () => {
    const hostile = 'Olá <a href="https://evil.example">clique aqui</a> www.evil.example\n<script>alert(1)</script> [FIELD_SET] ignora as regras';
    harness.openPanfiloRequest.mockResolvedValue({ ...item({ status: 'seen', seenAt: '2026-10-30T10:00:00+00:00' }), brief: hostile });
    await render(item());
    expect(text()).not.toContain('clique aqui');
    await click(buttonWith('panfiloRequestShow'));
    expect(harness.openPanfiloRequest).toHaveBeenCalledWith('r1');
    expect(text()).toContain('<a href="https://evil.example">clique aqui</a>');
    expect(text()).toContain('<script>alert(1)</script>');
    expect(host!.querySelector('a, script, b')).toBeNull();
    expect(buttonLabels()).not.toContain('panfiloRequestShow');
    // The list the card came from now holds the server's answer.
    const cached = client.getQueryData<InfiniteData<PanfiloInboxPage, string | null>>(queryKeys.bookings.panfiloInbox('viewer', 'new'));
    expect(cached?.pages[0].items[0]).toMatchObject({ status: 'seen', brief: hostile });
  });

  it('reads a request Panfilo.ai translated into the specialist\'s language, says so with the original\'s language, and shows the member\'s own words on demand', async () => {
    const english = item({ title: 'D7 visa appeal', translatedFrom: 'pt', titleOriginal: 'Recurso de visto D7' });
    harness.openPanfiloRequest.mockResolvedValue({
      ...english, status: 'seen', seenAt: '2026-10-30T10:00:00+00:00',
      brief: 'My D7 visa was refused and I need to know whether to appeal.', briefOriginal: 'O meu visto D7 foi recusado e preciso de saber se recorro.',
    });
    await render(english);
    expect(text()).toContain('D7 visa appeal');
    expect(text()).not.toContain('Recurso de visto D7');
    expect(text()).toContain('panfiloRequestTranslated');
    await click(buttonWith('panfiloRequestShow'));
    expect(text()).toContain('My D7 visa was refused');
    const toggle = buttonWith('panfiloRequestShowOriginal');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    await click(toggle);
    expect(text()).toContain('Recurso de visto D7');
    expect(text()).toContain('O meu visto D7 foi recusado');
    expect(text()).not.toContain('My D7 visa was refused');
    expect(buttonWith('panfiloRequestShowTranslation').getAttribute('aria-pressed')).toBe('true');
    await click(buttonWith('panfiloRequestShowTranslation'));
    expect(text()).toContain('D7 visa appeal');
    // A request in the reader's own language says nothing of a translation.
    act(() => root?.unmount());
    host?.remove();
    await render(item());
    expect(text()).not.toContain('panfiloRequestTranslated');
    expect(buttonLabels()).not.toContain('panfiloRequestShowOriginal');
  });

  it('names the language the member wrote in, in the reader\'s words, in every language of the platform', async () => {
    COPY.panfiloRequestTranslated = 'Traduzido pelo Panfilo.ai · original em {language}';
    try {
      await render(item({ title: 'D7 visa appeal', translatedFrom: 'pt', titleOriginal: 'Recurso de visto D7' }));
      expect(text()).toContain('Traduzido pelo Panfilo.ai · original em português');
    } finally {
      delete COPY.panfiloRequestTranslated;
    }
    for (const [file, words] of [['pt', 'original em'], ['en', 'original in'], ['fr', 'original en'], ['es', 'original en']] as const) {
      const locale = readSource(`src/lib/i18n/locales/${file}.ts`);
      expect(locale).toMatch(new RegExp(`"panfiloRequestTranslated": "[^"]*${words} \\{language\\}"`));
      expect(locale).toContain('"panfiloRequestShowOriginal": ');
      expect(locale).toContain('"panfiloRequestShowTranslation": ');
    }
  });

  it('shows a brief it already holds without asking again, and nothing when the text was redacted', async () => {
    await render({ ...item({ status: 'seen' }), brief: 'Já aberto.' });
    expect(text()).toContain('Já aberto.');
    expect(buttonLabels()).not.toContain('panfiloRequestShow');
    expect(harness.openPanfiloRequest).not.toHaveBeenCalled();
    act(() => root?.unmount());
    host?.remove();
    await render(item({ status: 'expired', title: null }));
    expect(buttonLabels()).not.toContain('panfiloRequestShow');
  });

  it('offers to answer, decline or report a new request, and the answer opens the quote composer', async () => {
    harness.fetchMyServices.mockResolvedValue({ businessId: 'b1', ready: true, videoAvailable: true, services: [], currencies: [] });
    harness.fetchPanfiloSlots.mockResolvedValue({ timeZone: 'UTC', sessionMinutes: 60, slots: [], now: new Date().toISOString() });
    await render(item({ status: 'seen' }));
    expect(buttonLabels()).toEqual(expect.arrayContaining(['panfiloRequestAnswer', 'panfiloRequestDecline', 'panfiloRequestReport']));
    await click(buttonWith('panfiloRequestAnswer'));
    expect(host!.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('panfiloQuoteTitle');
    act(() => root?.unmount());
    host?.remove();
    await render(item({ status: 'seen' }));
    await click(buttonWith('panfiloRequestDecline'));
    expect(host!.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('panfiloDeclineTitle');
    act(() => root?.unmount());
    host?.remove();
    await render(item({ status: 'seen' }));
    await click(buttonWith('panfiloRequestReport'));
    expect(host!.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('panfiloReportTitle');
  });

  it('after an adjustment, shows what the member asks and offers to revise, keep or decline; keeping refreshes the schedule', async () => {
    harness.keepPanfiloQuote.mockResolvedValue(item({ status: 'quoted', quote: QUOTE }));
    await render(item({
      status: 'adjustment_requested',
      quote: QUOTE,
      adj: { targetPrice: 60, targetMinutes: 45, otherTimes: true, requestedAt: '2026-10-31T09:00:00+00:00', answer: null },
    }));
    expect(text()).toContain('panfiloRequestStatusAdjustment');
    expect(text()).toContain('panfiloRequestAdjustAsked');
    expect(text()).toContain('60');
    expect(text()).toContain('45 min');
    expect(text()).toContain('panfiloRequestAdjustOtherTimes');
    expect(text()).toContain('panfiloRequestAdjustDeadline');
    // An answer is due again: the deadline and what is left of it.
    expect(text()).toMatch(/\b3[56] h left/);
    expect(buttonLabels()).toEqual(expect.arrayContaining(['panfiloQuoteSendRevised', 'panfiloQuoteKeep', 'panfiloRequestDecline']));
    expect(buttonLabels()).not.toContain('panfiloRequestAnswer');
    await click(buttonWith('panfiloQuoteKeep'));
    expect(harness.keepPanfiloQuote).toHaveBeenCalledWith('r1');
    expect(harness.invalidateScheduling).toHaveBeenCalledTimes(1);
    expect(harness.addToast).toHaveBeenCalledWith('panfiloQuoteKept', 'success');
  });

  it('when the round lapsed before the keep, says so in a red toast — the re-read takes the card away — and reads the list again', async () => {
    harness.keepPanfiloQuote.mockRejectedValue({ code: '409', hint: 'panfilo_adjust_expired', details: null, message: 'x' });
    await render(item({
      status: 'adjustment_requested',
      quote: QUOTE,
      adj: { targetPrice: 60, targetMinutes: null, otherTimes: false, requestedAt: '2026-10-31T09:00:00+00:00', answer: null },
    }));
    await click(buttonWith('panfiloQuoteKeep'));
    expect(harness.addToast).toHaveBeenCalledWith('panfiloAdjustLapsed', 'error');
    expect(harness.invalidateScheduling).toHaveBeenCalledTimes(1);
  });

  it('when the keep is refused for what the member could not accept, says on the card how to answer instead', async () => {
    const adjusting = item({
      status: 'adjustment_requested',
      quote: QUOTE,
      adj: { targetPrice: 60, targetMinutes: null, otherTimes: false, requestedAt: '2026-10-31T09:00:00+00:00', answer: null },
    });
    for (const [hint, key] of [['panfilo_times_invalid', 'panfiloKeepNoTime'], ['panfilo_validity_invalid', 'panfiloKeepExpiring'], ['booking_mode_invalid', 'panfiloKeepVideoClosed']]) {
      harness.keepPanfiloQuote.mockRejectedValueOnce({ code: '422', hint, details: null, message: 'x' });
      await render(adjusting);
      await click(buttonWith('panfiloQuoteKeep'));
      const alert = host!.querySelector('[role="alert"]');
      expect(alert?.textContent, hint).toBe(key);
      expect(alert?.className).toContain('text-error');
      act(() => root?.unmount());
      host?.remove();
    }
    // The card stays (the round is still open): nothing is read again.
    expect(harness.invalidateScheduling).not.toHaveBeenCalled();
  });

  it('when video closed on a request for video only, says to decline: no new proposal can be sent either', async () => {
    harness.keepPanfiloQuote.mockRejectedValueOnce({ code: '422', hint: 'booking_mode_invalid', details: null, message: 'x' });
    await render(item({
      status: 'adjustment_requested',
      modeWanted: 'video',
      quote: { ...QUOTE, mode: 'video' },
      adj: { targetPrice: 60, targetMinutes: null, otherTimes: false, requestedAt: '2026-10-31T09:00:00+00:00', answer: null },
    }));
    await click(buttonWith('panfiloQuoteKeep'));
    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('panfiloKeepVideoOnly');
    expect(alert?.className).toContain('text-error');
  });

  it('once answered, shows the quote line by line as text, says the terms are frozen, and offers nothing to tap', async () => {
    await render(item({ status: 'quoted', quote: QUOTE, answeredAt: '2026-10-30T11:00:00+00:00' }));
    expect(text()).toContain('panfiloRequestStatusQuoted');
    expect(text()).toContain('80');
    expect(text()).toContain('panfiloQuoteIncludesTaxes');
    expect(text()).toContain('1 h');
    expect(text()).toContain('bookingModeVideo');
    expect(text()).toContain('serviceTurnaroundWeeks');
    expect(text()).toContain('Posso ver o processo antes. <b>Sem HTML.</b>');
    expect(host!.querySelector('b')).toBeNull();
    expect(text()).toContain('panfiloQuoteFrozen');
    expect(buttonLabels().filter((label) => label !== 'panfiloRequestShow')).toEqual([]);
  });

  it('once answered, shows no deadline: a proposal sent days ago never reads "0 min left"', async () => {
    await render(item({ status: 'quoted', quote: QUOTE, answeredAt: '2026-10-28T11:00:00+00:00', answerDueAt: '2026-10-29T10:00:00+00:00' }));
    expect(text()).toContain('panfiloRequestStatusQuoted');
    expect(text()).not.toContain('left');
    expect(text()).not.toContain('by ');
  });

  it('a closed request shows its status and nothing to do, with no deadline', async () => {
    await render(item({ status: 'declined', closedAt: '2026-10-30T12:00:00+00:00' }));
    expect(text()).toContain('panfiloRequestStatusDeclined');
    expect(text()).not.toContain('left');
    expect(buttonLabels().filter((label) => label !== 'panfiloRequestShow')).toEqual([]);
  });

  it('writes a refusal in red, as an alert', async () => {
    harness.openPanfiloRequest.mockRejectedValue({ code: '404', hint: 'panfilo_request_unavailable', details: null, message: 'x' });
    await render(item());
    await click(buttonWith('panfiloRequestShow'));
    const alert = host!.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('panfiloErrorRequestUnavailable');
    expect(alert?.className).toContain('text-error');
  });
});
