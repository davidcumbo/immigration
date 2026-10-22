// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

async function renderFinance(): Promise<void> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(createElement(QueryClientProvider, { client }, createElement(FinanceSection)));
  });
  for (let turn = 0; turn < 5; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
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
    const text = host.textContent?.replace(/\s/g, ' ') ?? '';
    expect(text).toContain('120,00 €');
    expect(text).toContain('450,00 €');
    expect(text).toContain('60,00 €');
    expect(text).toContain('financeExpected');
    expect(text).toContain('financeFreeNote');
  });

  it('says nothing has been earned yet when no priced booking is completed', async () => {
    mocks.fetchHubFinance.mockResolvedValue({ currencyTotals: [], freeBookings: 0, recent: [] });
    await renderFinance();
    expect(host.textContent).toContain('hubNoRevenueYet');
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
});
