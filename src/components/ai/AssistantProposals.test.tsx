// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistantProposal } from '../../lib/aiAssistantClient';
import { fillCopy } from '../../lib/bookingTime';
import { localeTag } from '../../lib/i18n/language';
import pt from '../../lib/i18n/locales/pt';
import { formatDate } from '../relocation/format';

// A few keys keep their placeholders, so the filled copy is visible; every other key comes back as its own name.
const COPY: Record<string, string> = {
  panfiloQuoteRequestSend: 'Enviar pedido a {n} especialistas',
  panfiloQuoteRequestThree: '{n} para comparar',
  panfiloQuoteAcceptButton: 'Aceitar e marcar · {price}',
  // The member's real words: the placeholder the sentence holds must be the one the card fills.
  panfiloQuoteAcceptNegotiated: pt.panfiloQuoteAcceptNegotiated,
};
// Stable across renders, as the real context is: the hook's callbacks depend on t.
const mocks = vi.hoisted(() => ({ runPanfiloTool: vi.fn(), invalidateScheduling: vi.fn(), t: (key: string) => COPY[key] ?? key }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: mocks.t, language: 'pt' }) }));
vi.mock('../../lib/freshAccessToken', () => ({ freshAccessToken: async () => 'test-token' }));
vi.mock('../../lib/relocationClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relocationClient')>()),
  runPanfiloTool: mocks.runPanfiloTool,
}));
vi.mock('../../lib/bookings', () => ({ invalidateScheduling: mocks.invalidateScheduling }));

import { PanfiloToolsOffError } from '../../lib/relocationClient';
import { AssistantProposalCards, ProposalNoticeLine, toolFailureText, useAssistantProposals } from './AssistantProposals';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const TASK: AssistantProposal = {
  tool: 'create_or_update_task',
  summary: 'Criar a tarefa "Marcar consulta"',
  args: { title: 'Marcar consulta' },
  token: 'token-task',
  expiresAt: 1_900_000_000_000,
};
const BUDGET: AssistantProposal = {
  tool: 'create_or_update_budget_item',
  summary: 'Reservar 500 EUR para o alojamento',
  args: { label: 'Alojamento', amount: 500 },
  token: 'token-budget',
  expiresAt: 1_900_000_000_000,
};

const BOOKING: AssistantProposal = {
  tool: 'book_service',
  summary: 'Marcar "Consulta de visto" com Ana Advogada: terça-feira, 3 de novembro, 10:00–10:45',
  args: { specialist_id: 'spec-1', service_id: 'svc-1', starts_at: '2026-11-03T10:00:00.000Z', mode: 'standard' },
  token: 'token-booking',
  expiresAt: 1_900_000_000_000,
  preview: {
    kind: 'booking',
    serviceId: 'svc-1',
    serviceTitle: 'Consulta de visto',
    businessName: 'Ana Advogada',
    startsAt: '2026-11-03T10:00:00.000Z',
    endsAt: '2026-11-03T10:45:00.000Z',
    timeZone: 'Europe/Lisbon',
    minutes: 45,
    price: 80,
    currency: 'EUR',
    confirmation: 'manual',
    mode: 'standard',
    note: 'Quero tratar do visto D1',
  },
};

// Modo PANFILO.ai: the request, acceptance and adjustment cards, as the Worker signs them.
const RECIPIENT = { id: 'biz-1', name: 'Ana Advogada', verified: true, reasons: ['exact_kind', 'verified'] as const };
const BRUNO = { id: 'biz-2', name: 'Bruno Consultor', verified: false, reasons: ['country'] as const };
const CARLA = { id: 'biz-3', name: 'Carla Jurista', verified: true, reasons: ['language'] as const };
const REQUEST_PREVIEW = {
  kind: 'quote_request' as const,
  recipients: [{ ...RECIPIENT, reasons: [...RECIPIENT.reasons] }, { ...BRUNO, reasons: [...BRUNO.reasons] }],
  alternatives: [{ ...CARLA, reasons: [...CARLA.reasons] }],
  mostQualifiedId: 'biz-1',
  title: 'Visto D7',
  brief: 'Quero pedir o visto D7 para Portugal. <a href="https://evil.example">clica</a>',
  caseType: 'legal_review' as const, helpKind: 'lawyer' as const, country: 'PT', language: 'pt', mode: 'any' as const, window: 'two_weeks' as const, sensitive: true, answerHours: 48,
};
const REQUEST: AssistantProposal = {
  tool: 'request_specialist_quotes',
  summary: 'Pedir propostas a Ana Advogada e Bruno Consultor',
  args: { specialist_ids: ['biz-1', 'biz-2'], title: 'Visto D7', brief: REQUEST_PREVIEW.brief, case_type: 'legal_review', kind: 'lawyer', country: 'PT' },
  token: 'token-request',
  expiresAt: 1_900_000_000_000,
  target: 'quote_request',
  preview: REQUEST_PREVIEW,
};
const ACCEPT_PREVIEW = {
  kind: 'quote_accept' as const, quoteId: 'q-1', requestId: 'r-1', requestRef: 'P-7KQ2AB', title: 'Visto D7', specialist: 'Ana Advogada',
  startsAt: '2027-02-02T10:00:00.000Z', endsAt: '2027-02-02T10:45:00.000Z', timeZone: 'Europe/Lisbon', minutes: 45,
  price: 120, currency: 'EUR', includesTaxes: true, mode: 'video' as const, confirmation: 'auto' as const, validUntil: '2027-01-30T10:00:00.000Z', version: 1,
};
const ACCEPT: AssistantProposal = {
  tool: 'accept_specialist_quote',
  summary: 'Aceitar a proposta de Ana Advogada',
  args: { quote_id: 'q-1', starts_at: '2027-02-02T10:00:00.000Z', request_id: 'r-1' },
  token: 'token-accept',
  expiresAt: 1_900_000_000_000,
  target: 'accept:r-1',
  preview: ACCEPT_PREVIEW,
};
const ADJUST_PREVIEW = { kind: 'quote_adjust' as const, quoteId: 'q-1', requestRef: 'P-7KQ2AB', specialist: 'Ana Advogada', currency: 'EUR', targetPrice: 80, targetMinutes: null, otherTimes: false };
const ADJUST: AssistantProposal = {
  tool: 'ask_quote_adjustment',
  summary: 'Pedir 80 EUR a Ana Advogada',
  args: { quote_id: 'q-1', target_price: 80 },
  token: 'token-adjust',
  expiresAt: 1_900_000_000_000,
  target: 'adjust:q-1',
  preview: ADJUST_PREVIEW,
};
const WITHDRAW: AssistantProposal = {
  tool: 'withdraw_quote_request',
  summary: 'Retirar o pedido P-7KQ2AB',
  args: { request_id: 'r-1' },
  token: 'token-withdraw',
  expiresAt: 1_900_000_000_000,
  target: 'withdraw:r-1',
};

const onApplied = vi.fn();
let api: ReturnType<typeof useAssistantProposals>;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

/** The panel's chat in miniature: the hook, the cards it draws and the notice under them. */
function Chat() {
  api = useAssistantProposals({ userId: 'user-1', onApplied });
  return (
    <>
      <AssistantProposalCards
        proposals={api.proposals}
        applying={api.applying}
        onApply={(proposal) => void api.apply(proposal)}
        onDismiss={api.dismiss}
        onReprepare={(proposal, args) => void api.reprepare(proposal, args)}
      />
      <ProposalNoticeLine notice={api.notice} />
    </>
  );
}

beforeEach(() => {
  mocks.runPanfiloTool.mockReset();
  mocks.invalidateScheduling.mockReset();
  onApplied.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

const render = () => act(async () => root.render(
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><Chat /></MemoryRouter>
  </QueryClientProvider>,
));
const propose = (...items: AssistantProposal[]) => act(async () => api.add(items, 'answer-1'));
const button = (label: string) => Array.from(host.querySelectorAll('button')).find((candidate) => candidate.textContent?.includes(label)) as HTMLButtonElement;
const click = (label: string) => act(async () => { button(label).click(); });
const cards = () => host.querySelectorAll('[role="group"]');
const notice = () => host.querySelector('[role="status"]')?.textContent ?? null;

describe('the changes Panfilo.ai proposes in the Painel de Viagem chat', () => {
  it('draws nothing until it proposes something — and nothing is run by drawing it', async () => {
    await render();
    expect(host.innerHTML).toBe('');
    await propose(TASK);
    expect(cards()).toHaveLength(1);
    expect(host.textContent).toContain(TASK.summary);
    expect(mocks.runPanfiloTool).not.toHaveBeenCalled();
  });

  it('shows one card per proposal, asks the member to confirm, and ignores a proposal it already shows', async () => {
    await render();
    await propose(TASK, BUDGET);
    await propose(TASK);
    expect(cards()).toHaveLength(2);
    expect(host.textContent).toContain(BUDGET.summary);
    expect(button('confirm')).toBeDefined();
    expect(button('relocProposalDismiss')).toBeDefined();
    expect(host.textContent).toContain('relocProposalDesc');
  });

  it('keeps one card per change: a correction in a later answer takes the place of the card, under that answer', async () => {
    const card = { ...TASK, args: { id: 't1', status: 'todo' }, target: 't1' };
    await render();
    await propose(card, BUDGET);
    await act(async () => api.add([{ ...card, token: 'tok-newer', summary: 'Concluir a tarefa "Pedir o passaporte"', args: { id: 't1', status: 'done' } }], 'answer-2'));
    expect(cards()).toHaveLength(2);
    expect(host.textContent).toContain('Concluir a tarefa "Pedir o passaporte"');
    expect(api.proposals.find((entry) => entry.tool === TASK.tool)).toMatchObject({ token: 'tok-newer', messageId: 'answer-2' });
  });

  it('gives a change proposed again its fresh token under the newer answer, and keeps two cards for two different changes', async () => {
    const card = { ...TASK, args: { id: 't1', status: 'done' }, target: 't1' };
    await render();
    await propose(card);
    await act(async () => api.add([{ ...card, token: 'tok-again' }], 'answer-2'));
    // The same change: one card, with the newer token (the older one expires sooner), under the answer that speaks of it.
    expect(api.proposals).toEqual([{ ...card, token: 'tok-again', messageId: 'answer-2' }]);
    // Another change to the same task: a card of its own, or the first change would be lost.
    await act(async () => api.add([{ ...card, token: 'tok-priority', summary: 'Atualizar a tarefa "Pedir o passaporte"', args: { id: 't1', priority: 'high' } }], 'answer-3'));
    expect(cards()).toHaveLength(2);
  });

  it('lets a narrower proposal in a later answer take the place of the broader card: the member took part of it back', async () => {
    const broad = { ...TASK, args: { id: 't1', status: 'done', priority: 'high' }, target: 't1' };
    await render();
    await propose(broad);
    await act(async () => api.add([{ ...broad, token: 'tok-narrow', summary: 'Concluir a tarefa', args: { id: 't1', status: 'done' } }], 'answer-2'));
    expect(api.proposals).toEqual([expect.objectContaining({ token: 'tok-narrow', args: { id: 't1', status: 'done' } })]);
  });

  it('never swaps the card being confirmed: its twin would stay, and a second tap would make the change twice', async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.runPanfiloTool.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const card = { ...TASK, target: 'new:marcar consulta' };
    await render();
    await propose(card);
    act(() => { button('confirm').click(); });
    await act(async () => api.add([{ ...card, token: 'tok-again' }], 'answer-2'));
    await act(async () => { finish({ status: 'ok', name: TASK.tool, kind: 'write', result: { id: 't2' } }); });
    expect(cards()).toHaveLength(0);
  });

  it('shows what came for a card while it was being confirmed once that confirmation did not make the change', async () => {
    const card = { ...TASK, args: { id: 't1', priority: 'high' }, target: 't1' };
    const newer = { ...card, token: 'tok-newer', args: { id: 't1', priority: 'urgent' } };
    for (const [outcome, kept] of [
      // The card expired: it goes, and the newer one is there instead of nothing.
      [{ status: 'refused', name: TASK.tool, code: 'confirmation_invalid', message: 'x' }, 'expired'],
      // The change failed: the newer card takes the stale one's place.
      [{ status: 'error', name: TASK.tool, code: 'unavailable', message: 'O plano não está disponível agora.' }, 'failed'],
    ] as const) {
      let finish: (value: unknown) => void = () => {};
      mocks.runPanfiloTool.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
      await render();
      await act(async () => api.clear());
      await propose(card);
      act(() => { button('confirm').click(); });
      await act(async () => api.add([newer], 'answer-2'));
      expect(api.proposals.map((entry) => entry.token), kept).toEqual([card.token]);
      await act(async () => { finish(outcome); });
      expect(api.proposals, kept).toEqual([{ ...newer, messageId: 'answer-2' }]);
      // An expired card's "ask again" would be wrong with the newer card on screen; a failure still says why.
      expect(notice(), kept).toBe(kept === 'expired' ? null : 'O plano não está disponível agora.');
    }
  });

  it('shows a correction that came during a confirmation that worked, but never a second creation of what was just made', async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.runPanfiloTool.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const card = { ...TASK, args: { id: 't1', priority: 'high' }, target: 't1' };
    const newer = { ...card, token: 'tok-newer', args: { id: 't1', priority: 'urgent' } };
    await render();
    await propose(card);
    act(() => { button('confirm').click(); });
    await act(async () => api.add([newer], 'answer-2'));
    await act(async () => { finish({ status: 'ok', name: TASK.tool, kind: 'write', result: {} }); });
    expect(api.proposals).toEqual([{ ...newer, messageId: 'answer-2' }]);
  });

  it('replays only the newest of what came during a confirmation: a later word replaces an earlier held one', async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.runPanfiloTool.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const card = { ...TASK, args: { id: 't1', priority: 'high' }, target: 't1' };
    await render();
    await propose(card);
    act(() => { button('confirm').click(); });
    await act(async () => api.add([{ ...card, token: 'tok-b', args: { id: 't1', priority: 'urgent' } }], 'answer-2'));
    await act(async () => api.add([{ ...card, token: 'tok-c', args: { id: 't1', priority: 'low' } }], 'answer-3'));
    await act(async () => { finish({ status: 'error', name: TASK.tool, code: 'unavailable', message: 'x' }); });
    expect(api.proposals.map((entry) => entry.token)).toEqual(['tok-c']);
  });

  it('never brings back, after a reset, what came for a card while it was being confirmed', async () => {
    let finish: (value: unknown) => void = () => {};
    mocks.runPanfiloTool.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const card = { ...TASK, args: { id: 't1', priority: 'high' }, target: 't1' };
    await render();
    await propose(card);
    act(() => { button('confirm').click(); });
    await act(async () => api.add([{ ...card, token: 'tok-newer', args: { id: 't1', priority: 'urgent' } }], 'answer-2'));
    await act(async () => api.clear());
    await act(async () => { finish({ status: 'refused', name: TASK.tool, code: 'confirmation_invalid', message: 'x' }); });
    expect(cards()).toHaveLength(0);
  });

  it('shows on the card what the change writes, line by line, read from the arguments its token signs', async () => {
    await render();
    await propose({ ...TASK, summary: 'Concluir a tarefa "Pedir o passaporte"', args: { id: 't1', status: 'done', priority: 'high', due_date: '2026-11-03' }, target: 't1' });
    const text = cards()[0].textContent ?? '';
    for (const expected of ['Concluir a tarefa "Pedir o passaporte"', 'status', 'relocStatusDone', 'relocTaskPriority', 'relocPriorityHigh', 'relocTaskDue']) {
      expect(text, expected).toContain(expected);
    }
  });

  it('writes in red that a change was not made', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'error', name: TASK.tool, code: 'not_found', message: 'Essa tarefa já não está no teu plano de ação.' });
    await render();
    await propose(TASK);
    await click('confirm');
    expect(host.querySelector('[role="status"]')?.className).toContain('text-error');
  });

  it('says what happened to a card under the answer it belonged to', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'ok', name: TASK.tool, kind: 'write', result: { id: 't2' } });
    await render();
    await propose(TASK);
    await click('confirm');
    expect(api.notice).toMatchObject({ text: 'relocProposalDone', messageId: 'answer-1' });
  });

  it('applies the change only when the member confirms, with the token the server minted for exactly those arguments', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'ok', name: TASK.tool, kind: 'write', result: { id: 'task-1' } });
    await render();
    await propose(TASK, BUDGET);
    await click('confirm');
    expect(mocks.runPanfiloTool).toHaveBeenCalledTimes(1);
    expect(mocks.runPanfiloTool).toHaveBeenCalledWith({ tool: TASK.tool, args: TASK.args, confirmToken: TASK.token, language: 'pt' }, 'user-1');
    // The card that was confirmed goes; the other one still waits.
    expect(host.textContent).not.toContain(TASK.summary);
    expect(host.textContent).toContain(BUDGET.summary);
    expect(notice()).toBe('relocProposalDone');
    expect(onApplied).toHaveBeenCalledWith({ ...TASK, messageId: 'answer-1' });
  });

  it('forgets a dismissed proposal without running anything', async () => {
    await render();
    await propose(TASK);
    await click('relocProposalDismiss');
    expect(cards()).toHaveLength(0);
    expect(mocks.runPanfiloTool).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it('offers no second press while a change is being applied', async () => {
    let finish!: (outcome: unknown) => void;
    mocks.runPanfiloTool.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await render();
    await propose(TASK, BUDGET);
    await click('confirm');
    expect(api.applying).toBe(TASK.token);
    for (const candidate of Array.from(host.querySelectorAll('button'))) expect(candidate.disabled).toBe(true);
    await click('confirm');
    expect(mocks.runPanfiloTool).toHaveBeenCalledTimes(1);
    await act(async () => finish({ status: 'ok', name: TASK.tool, kind: 'write', result: {} }));
    expect(api.applying).toBeNull();
    for (const candidate of Array.from(host.querySelectorAll('button'))) expect(candidate.disabled).toBe(false);
  });

  it('tells the member an expired or altered proposal can no longer be applied, and drops it', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'refused', name: TASK.tool, code: 'confirmation_invalid', message: 'x' });
    await render();
    await propose(TASK);
    await click('confirm');
    expect(cards()).toHaveLength(0);
    expect(notice()).toBe('relocProposalExpired');
    expect(onApplied).not.toHaveBeenCalled();
  });

  it('keeps the card, and says why, when the server refuses for another reason', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'refused', name: TASK.tool, code: 'rate_limited', message: 'Muitos pedidos. Tenta daqui a pouco.' });
    await render();
    await propose(TASK);
    await click('confirm');
    expect(cards()).toHaveLength(1);
    expect(notice()).toBe('Muitos pedidos. Tenta daqui a pouco.');
    expect(onApplied).not.toHaveBeenCalled();
  });

  it('keeps the card when the request fails, and can be tried again', async () => {
    mocks.runPanfiloTool.mockRejectedValueOnce(new Error('Sem ligação.'));
    mocks.runPanfiloTool.mockResolvedValueOnce({ status: 'ok', name: TASK.tool, kind: 'write', result: {} });
    await render();
    await propose(TASK);
    await click('confirm');
    expect(cards()).toHaveLength(1);
    expect(notice()).toBe('Sem ligação.');
    await click('confirm');
    expect(cards()).toHaveLength(0);
    expect(notice()).toBe('relocProposalDone');
    expect(onApplied).toHaveBeenCalledTimes(1);
  });

  it('lets the next message end the notice without touching the cards that still wait', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'ok', name: TASK.tool, kind: 'write', result: {} });
    await render();
    await propose(TASK, BUDGET);
    await click('confirm');
    expect(notice()).toBe('relocProposalDone');
    await act(async () => api.clearNotice());
    expect(notice()).toBeNull();
    expect(cards()).toHaveLength(1);
  });

  it('forgets every card and the notice when the conversation is reset', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'ok', name: TASK.tool, kind: 'write', result: {} });
    await render();
    await propose(TASK, BUDGET);
    await click('confirm');
    expect(notice()).not.toBeNull();
    await act(async () => api.clear());
    expect(cards()).toHaveLength(0);
    expect(notice()).toBeNull();
  });
});

describe('a booking Panfilo.ai proposes', () => {
  it('shows the service as the booking\'s own review does — what, with whom, when, how long, how much, how it is confirmed — and where it will be seen', async () => {
    await render();
    await propose(BOOKING);
    const card = host.querySelector('[role="group"]') as HTMLElement;
    expect(card.getAttribute('aria-label')).toBe('panfiloBookingTitle');
    const text = card.textContent ?? '';
    for (const expected of ['Consulta de visto', 'Ana Advogada', 'bookingReviewService', 'bookingReviewWhen', 'bookingReviewDuration', 'bookingReviewPrice', 'bookingReviewConfirmation', 'bookingConfirmBySpecialist', 'bookingHoldNote', 'bookingPaymentNote']) {
      expect(text, expected).toContain(expected);
    }
    expect(text).toContain('“Quero tratar do visto D1”');
    // Where the member will see it, and clickable.
    const link = Array.from(card.querySelectorAll('a')).find((candidate) => candidate.getAttribute('href') === '/reservations');
    expect(link?.textContent).toBe('myReservations');
    expect(text).toContain('panfiloBookingWhere');
    // A booking is not "a change to the plan": its own line says nothing is booked until Confirm.
    expect(text).toContain('panfiloBookingDesc');
    expect(text).not.toContain('relocProposalDesc');
    expect(mocks.runPanfiloTool).not.toHaveBeenCalled();
  });

  it('books only when the member confirms — then says it was sent, tells where it is, and brings the bookings page up to date', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'ok', name: 'book_service', kind: 'write', result: { booking: { id: 'b1', status: 'pending' }, link: '/reservations' } });
    await render();
    await propose(BOOKING);
    await click('confirm');
    expect(mocks.runPanfiloTool).toHaveBeenCalledWith({ tool: 'book_service', args: BOOKING.args, confirmToken: 'token-booking', preview: BOOKING.preview, language: 'pt' }, 'user-1');
    expect(cards()).toHaveLength(0);
    expect(notice()).toBe('bookingSentTitle. bookingNotifyLine bookingSeeMine');
    const link = host.querySelector('[role="status"] a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/reservations');
    expect(mocks.invalidateScheduling).toHaveBeenCalledTimes(1);
    expect(mocks.invalidateScheduling.mock.calls[0][1]).toBe('user-1');
    expect(onApplied).toHaveBeenCalledWith({ ...BOOKING, messageId: 'answer-1' });
  });

  it('says "confirmed" when the service confirms at once', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'ok', name: 'book_service', kind: 'write', result: { booking: { id: 'b1', status: 'approved' }, link: '/reservations' } });
    await render();
    await propose({
      ...BOOKING,
      preview: BOOKING.preview?.kind === 'booking' ? { ...BOOKING.preview, confirmation: 'auto' as const } : null,
    });
    await click('confirm');
    expect(notice()).toBe('bookingConfirmedTitle. bookingSeeMine');
  });

  it('keeps the card and says why when the time was taken in the meantime — nothing is booked, nothing is refreshed', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'error', name: 'book_service', code: 'invalid', message: 'Esse horário acabou de ser reservado por outra pessoa. Escolhe outro.' });
    await render();
    await propose(BOOKING);
    await click('confirm');
    expect(cards()).toHaveLength(1);
    expect(notice()).toBe('Esse horário acabou de ser reservado por outra pessoa. Escolhe outro.');
    expect(mocks.invalidateScheduling).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it('asks again when the service changed after the card was drawn (the confirmation no longer matches)', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'refused', name: 'book_service', code: 'confirmation_invalid', message: 'x' });
    await render();
    await propose(BOOKING);
    await click('confirm');
    expect(cards()).toHaveLength(0);
    expect(notice()).toBe('relocProposalExpired');
  });

  it('draws any other proposal as before, with its summary and the generic title', async () => {
    await render();
    await propose(TASK);
    const card = host.querySelector('[role="group"]') as HTMLElement;
    expect(card.getAttribute('aria-label')).toBe('relocProposalTitle');
    expect(card.textContent).toContain(TASK.summary);
    expect(card.querySelector('a')).toBeNull();
  });
});

describe('the request for quotes Panfilo.ai asks the member to send (Modo PANFILO.ai)', () => {
  it('shows who receives it with their reasons, the exact text as text, the facts and what is asked — and its button names the commitment', async () => {
    await render();
    await propose(REQUEST);
    const card = host.querySelector('[role="group"]') as HTMLElement;
    expect(card.getAttribute('aria-label')).toBe('panfiloQuoteRequestTitle');
    const content = card.textContent ?? '';
    for (const expected of ['Ana Advogada', 'Bruno Consultor', 'panfiloReasonExactKind', 'panfiloReasonVerified', 'panfiloReasonCountry', 'Visto D7', REQUEST_PREVIEW.brief,
      'panfiloRequestCaseLegalReview', 'relocSpecialistKind_lawyer', 'Portugal', 'panfiloRequestModeAny', 'panfiloRequestWindowTwoWeeks',
      'panfiloQuoteRequestAsks', 'panfiloQuoteRequestAnonymous', 'panfiloQuoteRequestAnswerHours', 'panfiloQuoteRequestNoCommitment', 'panfiloQuoteRequestSensitive', 'panfiloQuoteRequestDesc']) {
      expect(content, expected).toContain(expected);
    }
    // The alternatives are offered, never shown as recipients; the brief is never markup or a link.
    expect(content).not.toContain('Carla Jurista');
    expect(card.querySelector('blockquote a')).toBeNull();
    expect(button('Enviar pedido a 2 especialistas')).toBeDefined();
    expect(button('panfiloQuoteRequestNotNow')).toBeDefined();
    expect(mocks.runPanfiloTool).not.toHaveBeenCalled();
  });

  it('lets the member narrow the request to the most qualified, or widen it to three: the server prepares the card again and it takes this one\'s place', async () => {
    const narrowed = { status: 'confirmation_required', name: 'request_specialist_quotes', args: { ...REQUEST.args, specialist_ids: ['biz-1'] }, token: 'token-one', expiresAt: 1_900_000_000_000, summary: 'Pedir proposta a Ana Advogada', target: 'quote_request', preview: { ...REQUEST_PREVIEW, recipients: [REQUEST_PREVIEW.recipients[0]], alternatives: [REQUEST_PREVIEW.recipients[1], ...REQUEST_PREVIEW.alternatives] } };
    mocks.runPanfiloTool.mockResolvedValue(narrowed);
    await render();
    await propose(REQUEST);
    expect(button('3 para comparar')).toBeDefined();
    await click('panfiloQuoteRequestOne');
    expect(mocks.runPanfiloTool).toHaveBeenCalledWith({ tool: 'request_specialist_quotes', args: { ...REQUEST.args, specialist_ids: ['biz-1'] }, language: 'pt' }, 'user-1');
    expect(cards()).toHaveLength(1);
    expect(api.proposals[0]).toMatchObject({ token: 'token-one', messageId: 'answer-1' });
    expect(host.textContent).not.toContain('Bruno Consultor');
    expect(button('panfiloQuoteRequestSendOne')).toBeDefined();
  });

  it('widens a request the model made for two to the three the server ranked — and never says three are chosen while two are listed', async () => {
    const three = [...REQUEST_PREVIEW.recipients, ...REQUEST_PREVIEW.alternatives];
    const widened = { status: 'confirmation_required', name: 'request_specialist_quotes', args: { ...REQUEST.args, specialist_ids: ['biz-1', 'biz-2', 'biz-3'] }, token: 'token-three', expiresAt: 1_900_000_000_000, summary: 'Pedir propostas a três especialistas', target: 'quote_request', preview: { ...REQUEST_PREVIEW, recipients: three, alternatives: [] } };
    mocks.runPanfiloTool.mockResolvedValue(widened);
    await render();
    await propose(REQUEST);
    // Two of three listed is neither option: nothing is checked, and the first radio is the Tab stop.
    expect(button('3 para comparar').getAttribute('aria-checked')).toBe('false');
    expect(button('panfiloQuoteRequestOne').getAttribute('aria-checked')).toBe('false');
    expect(button('panfiloQuoteRequestOne').tabIndex).toBe(0);
    await click('3 para comparar');
    expect(mocks.runPanfiloTool).toHaveBeenCalledWith({ tool: 'request_specialist_quotes', args: { ...REQUEST.args, specialist_ids: ['biz-1', 'biz-2', 'biz-3'] }, language: 'pt' }, 'user-1');
    expect(cards()).toHaveLength(1);
    expect(host.textContent).toContain('Carla Jurista');
    expect(button('Enviar pedido a 3 especialistas')).toBeDefined();
    expect(button('3 para comparar').getAttribute('aria-checked')).toBe('true');
    // The three are already the card's: choosing them again asks the server for nothing.
    await click('3 para comparar');
    expect(mocks.runPanfiloTool).toHaveBeenCalledTimes(1);
  });

  it('checks "only the most qualified" only for the one the server ranks first: someone else alone is neither, and the option asks for the first', async () => {
    const [ana, bruno] = REQUEST_PREVIEW.recipients;
    const toBruno = { ...REQUEST, token: 'token-bruno', args: { ...REQUEST.args, specialist_ids: ['biz-2'] }, preview: { ...REQUEST_PREVIEW, recipients: [bruno], alternatives: [ana, ...REQUEST_PREVIEW.alternatives] } };
    const toAna = { status: 'confirmation_required', name: 'request_specialist_quotes', args: { ...REQUEST.args, specialist_ids: ['biz-1'] }, token: 'token-ana', expiresAt: 1_900_000_000_000, summary: 'Pedir proposta a Ana Advogada', target: 'quote_request', preview: { ...REQUEST_PREVIEW, recipients: [ana], alternatives: [bruno, ...REQUEST_PREVIEW.alternatives] } };
    mocks.runPanfiloTool.mockResolvedValue(toAna);
    await render();
    await propose(toBruno);
    expect(button('panfiloQuoteRequestOne').getAttribute('aria-checked')).toBe('false');
    expect(button('3 para comparar').getAttribute('aria-checked')).toBe('false');
    await click('panfiloQuoteRequestOne');
    expect(mocks.runPanfiloTool).toHaveBeenCalledWith({ tool: 'request_specialist_quotes', args: { ...REQUEST.args, specialist_ids: ['biz-1'] }, language: 'pt' }, 'user-1');
    expect(api.proposals[0]).toMatchObject({ token: 'token-ana' });
    expect(button('panfiloQuoteRequestOne').getAttribute('aria-checked')).toBe('true');
  });

  it('sends only when the member presses Send — then says so, points to the Propostas tab and brings it up to date', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'ok', name: 'request_specialist_quotes', kind: 'write', result: { request: { id: 'r-1', ref: 'P-7KQ2AB', status: 'open' }, link: '/reservations?tab=proposals' } });
    await render();
    await propose(REQUEST);
    await click('Enviar pedido a 2 especialistas');
    // The card goes back with its token: a confirm whose answer is lost is read back as done.
    expect(mocks.runPanfiloTool).toHaveBeenCalledWith({ tool: REQUEST.tool, args: REQUEST.args, confirmToken: 'token-request', preview: REQUEST.preview, language: 'pt' }, 'user-1');
    expect(cards()).toHaveLength(0);
    expect(notice()).toBe('panfiloQuoteRequestSent panfiloTrackerSee');
    expect(host.querySelector('[role="status"] a')?.getAttribute('href')).toBe('/reservations?tab=proposals');
    expect(mocks.invalidateScheduling).toHaveBeenCalledTimes(1);
  });
});

describe('the quote Panfilo.ai asks the member to accept, and the adjustment and withdrawal it proposes', () => {
  it('draws the acceptance as the booking\'s own review plus the quote\'s lines, and its button states the price', async () => {
    await render();
    await propose(ACCEPT);
    const card = host.querySelector('[role="group"]') as HTMLElement;
    expect(card.getAttribute('aria-label')).toBe('panfiloQuoteAcceptTitle');
    const content = card.textContent ?? '';
    for (const expected of ['Visto D7', 'Ana Advogada', 'bookingReviewService', 'bookingReviewWhen', 'bookingReviewPrice', 'bookingConfirmImmediate',
      'panfiloQuoteRowTaxes', 'panfiloQuoteAcceptTaxesYes',
      'panfiloQuoteAcceptPayment', 'panfiloQuoteAcceptReveal', 'panfiloQuoteAcceptCloses', 'panfiloQuoteAcceptDesc', 'panfiloBookingWhere']) {
      expect(content, expected).toContain(expected);
    }
    // Until when the offer stands, once, in the member's words with the date in them — never a raw "{date}".
    const validUntil = formatDate(ACCEPT_PREVIEW.validUntil, localeTag('pt'), true);
    expect(content).toContain(fillCopy(pt.panfiloQuoteAcceptNegotiated, { date: validUntil }));
    expect(content.split(validUntil)).toHaveLength(2);
    expect(content).not.toContain('{');
    const accept = button('Aceitar e marcar ·');
    expect(accept?.textContent).toContain('120');
  });

  it('draws the acceptance and the adjustment of a page that has no name: the terms, without a line for the name', async () => {
    await render();
    await propose({ ...ACCEPT, preview: { ...ACCEPT_PREVIEW, specialist: null } }, { ...ADJUST, preview: { ...ADJUST_PREVIEW, specialist: null } });
    const [accept, adjust] = Array.from(cards());
    const labels = (card: Element) => Array.from(card.querySelectorAll('dt')).map((node) => node.textContent);
    expect(accept.getAttribute('aria-label')).toBe('panfiloQuoteAcceptTitle');
    expect(labels(accept)).toEqual(expect.arrayContaining(['bookingReviewService', 'bookingReviewWhen', 'bookingReviewPrice', 'panfiloQuoteRowTaxes']));
    expect(labels(accept)).not.toContain('specialist');
    expect(button('Aceitar e marcar ·')?.textContent).toContain('120');
    expect(adjust.getAttribute('aria-label')).toBe('panfiloQuoteAdjustTitle');
    expect(labels(adjust)).toEqual(['panfiloQuoteAdjustPrice']);
    expect(adjust.textContent).toContain('80');
  });

  it('never lets the member confirm a booking, request, acceptance or adjustment whose details could not be read: the card says so in red, and Atualizar prepares it again', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'confirmation_required', name: ACCEPT.tool, args: ACCEPT.args, token: 'token-accept-again', expiresAt: 1_900_000_000_000, summary: ACCEPT.summary, target: 'accept:r-1', preview: ACCEPT_PREVIEW });
    await render();
    await propose({ ...ACCEPT, preview: undefined }, { ...REQUEST, preview: undefined }, { ...BOOKING, preview: undefined }, { ...ADJUST, preview: undefined }, WITHDRAW);
    expect(cards()).toHaveLength(5);
    // A red line on each of the four, and Atualizar where Confirm was: no button agrees to what was never shown.
    const alerts = Array.from(host.querySelectorAll('[role="alert"]'));
    expect(alerts.map((alert) => alert.textContent)).toEqual(Array(4).fill('panfiloCardUnreadable'));
    for (const alert of alerts) expect(alert.className).toContain('text-error');
    expect(button('confirm')).toBeUndefined();
    expect(Array.from(host.querySelectorAll('button')).filter((candidate) => candidate.textContent === 'refresh')).toHaveLength(4);
    // A withdrawal has no details to read: its own button stays.
    expect(button('panfiloWithdrawButton')).toBeDefined();
    await click('refresh');
    expect(mocks.runPanfiloTool).toHaveBeenCalledWith({ tool: ACCEPT.tool, args: ACCEPT.args, language: 'pt' }, 'user-1');
    expect(api.proposals.find((entry) => entry.tool === ACCEPT.tool)).toMatchObject({ token: 'token-accept-again', preview: ACCEPT_PREVIEW });
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(3);
    expect(button('Aceitar e marcar ·')?.textContent).toContain('120');
  });

  it('books the negotiated consultation only on that press, then says it is confirmed and refreshes the bookings once', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'ok', name: 'accept_specialist_quote', kind: 'write', result: { booking: { id: 'b1', status: 'approved', service: null }, link: '/reservations' } });
    await render();
    await propose(ACCEPT);
    await click('Aceitar e marcar ·');
    expect(mocks.runPanfiloTool).toHaveBeenCalledWith({ tool: ACCEPT.tool, args: ACCEPT.args, confirmToken: 'token-accept', preview: ACCEPT.preview, language: 'pt' }, 'user-1');
    expect(cards()).toHaveLength(0);
    expect(notice()).toBe('bookingConfirmedTitle. bookingSeeMine');
    expect(mocks.invalidateScheduling).toHaveBeenCalledTimes(1);
  });

  it('draws the adjustment\'s targets and the withdrawal\'s summary, each with its own button, and refreshes the tracker once made', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'ok', name: 'ask_quote_adjustment', kind: 'write', result: { request_ref: 'P-7KQ2AB', recipient_status: 'adjustment_requested' } });
    await render();
    await propose(ADJUST, WITHDRAW);
    const [adjust, withdraw] = Array.from(cards());
    expect(adjust.getAttribute('aria-label')).toBe('panfiloQuoteAdjustTitle');
    expect(adjust.textContent).toContain('panfiloQuoteAdjustPrice');
    expect(adjust.textContent).toContain('panfiloQuoteAdjustOnce');
    expect(withdraw.getAttribute('aria-label')).toBe('panfiloWithdrawTitle');
    expect(withdraw.textContent).toContain(WITHDRAW.summary);
    expect(button('panfiloWithdrawButton')).toBeDefined();
    await click('panfiloQuoteAdjustButton');
    expect(notice()).toBe('panfiloQuoteAdjustSent');
    expect(mocks.invalidateScheduling).toHaveBeenCalledTimes(1);
    mocks.runPanfiloTool.mockResolvedValue({ status: 'ok', name: 'withdraw_quote_request', kind: 'write', result: { request: { id: 'r-1', ref: 'P-7KQ2AB', status: 'withdrawn' } } });
    await click('panfiloWithdrawButton');
    expect(notice()).toBe('panfiloWithdrawn');
    expect(mocks.invalidateScheduling).toHaveBeenCalledTimes(2);
    expect(cards()).toHaveLength(0);
  });

  it('draws a proposal the tracker minted under its own place, and ignores anything that is not a proposal', async () => {
    await render();
    await act(async () => api.propose({ status: 'confirmation_required', name: ACCEPT.tool, args: ACCEPT.args, token: 'tok-tracker', expiresAt: 1_900_000_000_000, summary: ACCEPT.summary, target: 'accept:r-1', preview: ACCEPT.preview }, 'tracker'));
    expect(api.proposals).toEqual([{ ...ACCEPT, token: 'tok-tracker', messageId: 'tracker' }]);
    await act(async () => api.propose({ status: 'error', name: ACCEPT.tool, code: 'invalid', message: 'x' }, 'tracker'));
    expect(cards()).toHaveLength(1);
  });

  it('offers "Atualizar" on a card past its token\'s life, which asks the server for the card again without a model turn', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'confirmation_required', name: TASK.tool, args: TASK.args, token: 'token-fresh', expiresAt: 1_900_000_000_000, summary: TASK.summary });
    await render();
    // Far past the mount clock — not Date.now()-1, which can still land after the frozen "now".
    await propose({ ...TASK, expiresAt: 1 });
    expect(button('confirm')).toBeUndefined();
    expect(host.textContent).toContain('relocProposalExpired');
    await click('refresh');
    expect(mocks.runPanfiloTool).toHaveBeenCalledWith({ tool: TASK.tool, args: TASK.args, language: 'pt' }, 'user-1');
    expect(api.proposals).toEqual([{ ...TASK, token: 'token-fresh', messageId: 'answer-1' }]);
    expect(button('confirm')).toBeDefined();
    expect(button('refresh')).toBeUndefined();
  });

  it('keeps the stale card and says why when the server will not prepare it again', async () => {
    mocks.runPanfiloTool.mockResolvedValue({ status: 'error', name: TASK.tool, code: 'not_found', message: 'Essa tarefa já não está no teu plano de ação.' });
    await render();
    await propose({ ...TASK, expiresAt: 1 });
    await click('refresh');
    expect(cards()).toHaveLength(1);
    expect(notice()).toBe('Essa tarefa já não está no teu plano de ação.');
    expect(host.querySelector('[role="status"]')?.className).toContain('text-error');
  });

  it('says in the member\'s words when the tools are off for this account, instead of the route\'s "not found"', async () => {
    mocks.runPanfiloTool.mockRejectedValue(new PanfiloToolsOffError());
    await render();
    await propose(TASK);
    await click('confirm');
    expect(notice()).toBe('panfiloToolsOff');
    expect(toolFailureText(new PanfiloToolsOffError(), mocks.t)).toBe('panfiloToolsOff');
    expect(toolFailureText(new Error('Sem ligação.'), mocks.t)).toBe('Sem ligação.');
    expect(toolFailureText('boom', mocks.t)).toBe('relocToolError');
  });
});
