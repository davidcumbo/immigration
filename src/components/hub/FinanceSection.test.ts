// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ fetchHubFinance: vi.fn() }));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' }, session: null }) }));
vi.mock('../../lib/professionalHub', () => ({
  fetchHubFinance: mocks.fetchHubFinance,
  hubQueryKeys: { finance: (userId: string) => ['professional-hub', 'finance', userId] },
}));

import { FinanceSection } from './FinanceSection';

let host: HTMLDivElement;
let root: Root;

async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function renderFinance(): Promise<void> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(createElement(QueryClientProvider, { client }, createElement(FinanceSection)));
  });
  await settle();
}

const text = () => host.textContent?.replace(/\s/g, ' ') ?? '';

beforeEach(() => {
  // The figures count up from 0 unless the reader asked for less motion: here they show their value at once.
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('the money earned', () => {
  it('shows each currency\'s month, all time and expected totals, and counts free bookings apart', async () => {
    mocks.fetchHubFinance.mockResolvedValue({
      currencyTotals: [{ currency: 'EUR', monthTotal: 120, allTimeTotal: 450, monthBookings: 3, expectedTotal: 60 }],
      freeBookings: 2,
      recent: [],
    });
    await renderFinance();
    // Intl writes a no-break space before the euro sign.
    expect(text()).toContain('120,00 €');
    expect(text()).toContain('450,00 €');
    expect(text()).toContain('60,00 €');
    expect(text()).toContain('financeExpected');
    expect(text()).toContain('financeFreeNote');
  });

  it('gives each currency a card of its own, the first one in orange, and never a combined total', async () => {
    mocks.fetchHubFinance.mockResolvedValue({
      currencyTotals: [
        { currency: 'EUR', monthTotal: 100, allTimeTotal: 400, monthBookings: 2, expectedTotal: 0 },
        { currency: 'AOA', monthTotal: 50000, allTimeTotal: 200000, monthBookings: 1, expectedTotal: 0 },
      ],
      freeBookings: 0,
      recent: [],
    });
    await renderFinance();
    const cards = Array.from(host.querySelectorAll('.hubd-offer-money'));
    expect(cards).toHaveLength(2);
    expect(cards.map((card) => card.classList.contains('dash-card--accent'))).toEqual([true, false]);
    expect(cards.map((card) => card.querySelector('.dash-chip')?.textContent)).toEqual(['EUR', 'AOA']);
    // The month is a share of everything earned so far in that currency (a quarter here).
    expect(cards.map((card) => card.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'))).toEqual(['25', '25']);
  });

  it('says nothing has been earned yet when no priced booking is completed', async () => {
    mocks.fetchHubFinance.mockResolvedValue({ currencyTotals: [], freeBookings: 0, recent: [] });
    await renderFinance();
    expect(host.textContent).toContain('hubNoRevenueYet');
    expect(host.textContent).toContain('hubNoTransactions');
    expect(host.textContent).not.toContain('financeFreeNote');
  });

  it('shows a recent booking without a price as free, and names its service', async () => {
    mocks.fetchHubFinance.mockResolvedValue({
      currencyTotals: [],
      freeBookings: 1,
      recent: [{
        id: 'r-1',
        status: 'completed',
        startsAt: '2026-10-01T08:00:00.000Z',
        timeZone: 'Europe/Lisbon',
        serviceTitle: 'Orientação',
        price: null,
        currency: null,
        clientName: 'Bruno',
      }],
    });
    await renderFinance();
    expect(host.textContent).toContain('Orientação');
    expect(host.textContent).toContain('serviceFree');
  });

  it('marks a recent booking earned (completed, green) or still expected (approved, orange)', async () => {
    const booking = (id: string, status: string) => ({
      id, status, startsAt: '2026-10-01T08:00:00.000Z', timeZone: 'Europe/Lisbon', serviceTitle: 'Orientação', price: 40, currency: 'EUR', clientName: null,
    });
    mocks.fetchHubFinance.mockResolvedValue({ currencyTotals: [], freeBookings: 0, recent: [booking('a', 'completed'), booking('b', 'approved')] });
    await renderFinance();
    const chips = Array.from(host.querySelectorAll('.dash-rows .dash-chip'));
    expect(chips.map((chip) => [chip.textContent, chip.className])).toEqual([
      ['bookingStatusCompleted', 'dash-chip dash-chip--good'],
      ['bookingStatusApproved', 'dash-chip dash-chip--accent'],
    ]);
    // A booking whose client is gone still has a name to show.
    expect(host.textContent).toContain('hubUnknownClient');
  });

  it('says in red that the figures could not be read, and reads them again on request', async () => {
    mocks.fetchHubFinance.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
      currencyTotals: [{ currency: 'EUR', monthTotal: 120, allTimeTotal: 450, monthBookings: 3, expectedTotal: 60 }], freeBookings: 0, recent: [],
    });
    await renderFinance();
    expect(host.querySelector('[role="alert"]')?.className).toContain('text-error');
    const retry = Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'retry');
    await act(async () => {
      retry?.click();
    });
    await settle();
    expect(text()).toContain('120,00 €');
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});
