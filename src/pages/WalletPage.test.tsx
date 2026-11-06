// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WalletOverview } from '../lib/panfiloCoins';

const mocks = vi.hoisted(() => ({ fetchWalletOverview: vi.fn(), t: (key: string) => key }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: mocks.t, language: 'pt' }) }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, profile: { full_name: 'Daniel Paulo', avatar_url: null } }) }));
vi.mock('../lib/panfiloCoins', async (original) => ({ ...(await original<typeof import('../lib/panfiloCoins')>()), fetchWalletOverview: mocks.fetchWalletOverview }));

import { WalletPage } from './WalletPage';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const overview: WalletOverview = {
  balance: 110,
  total_earned: 320.5,
  total_spent: 210.5,
  movements: [
    { id: 'm1', item_name: 'Guia de vistos', price_paid: 25, created_at: '2026-10-30T10:00:00Z', status: 'completed', direction: 'in', counterparty: 'Ana Ferreira' },
    { id: 'm2', item_name: 'Tradução juramentada', price_paid: 80.5, created_at: '2026-10-29T10:00:00Z', status: 'completed', direction: 'out', counterparty: null },
  ],
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  mocks.fetchWalletOverview.mockReset();
});
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ''; });

async function render() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(<QueryClientProvider client={client}><MemoryRouter><WalletPage /></MemoryRouter></QueryClientProvider>);
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim();

describe('the wallet page, laid out as Settings is', () => {
  it('shows the balance as three value rows with the amount as the quiet value', async () => {
    mocks.fetchWalletOverview.mockResolvedValue(overview);
    await render();
    const rows = Array.from(host.querySelectorAll('.ui-list-row')).filter((row) => row.querySelector('.ui-list-value--quiet'));
    expect(rows.map((row) => text(row.querySelector('.ui-list-title')))).toEqual(['hubCoinBalance', 'coinsEarned', 'coinsSpent']);
    expect(rows.map((row) => text(row.querySelector('.ui-list-value--quiet')))).toEqual(['Pc110.00', 'Pc320.50', 'Pc210.50']);
  });

  it('lists each movement as a row: item, direction word and counterparty, signed amount', async () => {
    mocks.fetchWalletOverview.mockResolvedValue(overview);
    await render();
    const rows = Array.from(host.querySelectorAll('ul.ui-card > li.ui-list-row'));
    expect(rows).toHaveLength(2);
    expect(text(rows[0].querySelector('.ui-list-title'))).toBe('Guia de vistos');
    expect(text(rows[0].querySelector('.ui-list-desc'))).toContain('walletSold · Ana Ferreira');
    expect(text(rows[1].querySelector('.ui-list-desc'))).toContain('walletBought');
    expect(text(rows[1].querySelector('.ui-list-desc'))).not.toContain('·  ·');
    expect(text(rows[0].querySelector('.ui-list-value'))).toBe('+ Pc25.00');
    expect(text(rows[1].querySelector('.ui-list-value'))).toBe('− Pc80.50');
  });

  it('colours only the money coming in, in the accent — never red or yellow', async () => {
    mocks.fetchWalletOverview.mockResolvedValue(overview);
    await render();
    const [incoming, outgoing] = Array.from(host.querySelectorAll('ul.ui-card > li .ui-list-value'));
    expect(incoming.className).toContain('text-accent');
    expect(outgoing.className).not.toMatch(/text-(accent|error|red|amber|yellow)/);
  });

  it('keeps the sign with its amount so a narrow row cannot strand it on its own line', async () => {
    mocks.fetchWalletOverview.mockResolvedValue(overview);
    await render();
    const unit = host.querySelector('ul.ui-card > li .ui-list-value > span');
    expect(unit?.className).toContain('whitespace-nowrap');
    expect(text(unit)).toBe('+ Pc25.00');
  });

  it('keeps the market link in the bar, as a round control with a name', async () => {
    mocks.fetchWalletOverview.mockResolvedValue(overview);
    await render();
    const link = host.querySelector('header.ui-bar a[href="/market"]');
    expect(link?.className).toContain('ui-control');
    expect(link?.getAttribute('aria-label')).toBe('marketCentral');
    expect(host.querySelector('header.ui-bar h1')?.textContent).toBe('yourDigitalWallet');
  });

  it('says there are no movements with the platform empty state', async () => {
    mocks.fetchWalletOverview.mockResolvedValue({ ...overview, movements: [] });
    await render();
    expect(host.querySelector('ul.ui-card')).toBeNull();
    expect(text(host.querySelector('.ui-empty'))).toContain('hubNoTransactions');
  });

  it('shows rows of the same shape while the balance loads', async () => {
    mocks.fetchWalletOverview.mockReturnValue(new Promise(() => {}));
    await render();
    const busy = host.querySelector('[aria-busy="true"]');
    expect(busy?.querySelectorAll('.ui-list-row').length).toBe(9);
    expect(host.querySelector('.ui-list-value')).toBeNull();
  });

  it('reports a failed read as red text with a way to try again', async () => {
    mocks.fetchWalletOverview.mockRejectedValue(new Error('down'));
    await render();
    const alert = host.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('hubLoadError');
    expect(alert?.className).toContain('text-error');
    expect(host.querySelector('.ui-list-value')).toBeNull();
    mocks.fetchWalletOverview.mockResolvedValue(overview);
    const retry = Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'retry');
    await act(async () => { retry!.click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(mocks.fetchWalletOverview).toHaveBeenCalledTimes(2);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelectorAll('ul.ui-card > li')).toHaveLength(2);
  });
});
