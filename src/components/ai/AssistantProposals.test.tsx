// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistantProposal } from '../../lib/aiAssistantClient';

// Stable across renders, as the real context is: the hook's callbacks depend on t.
const mocks = vi.hoisted(() => ({ runPanfiloTool: vi.fn(), invalidateScheduling: vi.fn(), t: (key: string) => key }));
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: mocks.t, language: 'pt' }) }));
vi.mock('../../lib/relocationClient', () => ({ runPanfiloTool: mocks.runPanfiloTool }));
vi.mock('../../lib/bookings', () => ({ invalidateScheduling: mocks.invalidateScheduling }));

import { AssistantProposalCards, ProposalNoticeLine, useAssistantProposals } from './AssistantProposals';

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
    expect(mocks.runPanfiloTool).toHaveBeenCalledWith({ tool: 'book_service', args: BOOKING.args, confirmToken: 'token-booking', language: 'pt' }, 'user-1');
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
    await propose({ ...BOOKING, preview: { ...BOOKING.preview!, confirmation: 'auto' } });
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
