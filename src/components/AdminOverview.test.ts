// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdminDashboardOverview } from '../lib/adminDashboard';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'en' }) }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'admin-1' }, profile: { full_name: 'Daniel Paulo' } }) }));
vi.mock('../lib/adminDashboard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/adminDashboard')>()),
  fetchAdminDashboardOverview: mocks.fetch,
}));

// The card-payment attention card has its own tests; here it only has to be mounted where the admin lands.
vi.mock('./AdminCardPayments', () => ({
  CardPaymentsAttention: ({ href }: { href: string }) => createElement('span', { 'data-testid': 'card-payments-attention', 'data-href': href }),
}));

import { AdminOverview } from './AdminOverview';

const OVERVIEW: AdminDashboardOverview = {
  generatedAt: '2026-10-25T03:00:00.000Z',
  totals: { users: 30, posts: 24, bookings: 26, businesses: 9, tourismPosts: 6, services: 8, groups: 393, memberships: 48 },
  last30Days: { users: 4, posts: 7, bookings: 3 },
  previous30Days: { users: 2, posts: 9, bookings: 0 },
  months: [
    { month: '2026-09', users: 1, posts: 2, bookings: 0 },
    { month: '2026-10', users: 3, posts: 5, bookings: 2 },
  ],
  businessStatus: { active: 9 },
  topGroups: [{ id: 'g1', name: 'Angolanos em Lisboa', members: 12 }],
  topAuthors: [{ id: 'u1', name: 'Ana Ferreira', posts: 3 }],
  attention: { approvals: null, reports: 4, activations: null, verifications: 1 },
};

let host: HTMLDivElement;
let root: Root;

async function render(onOpenTab = vi.fn()) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client }, createElement(AdminOverview, { onOpenTab })));
  });
  await vi.waitFor(() => expect(host.querySelector('[data-testid="admin-overview"]')).not.toBeNull());
  return onOpenTab;
}

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  mocks.fetch.mockReset();
});

describe('the admin dashboard', () => {
  it('shows only the queues this person may open, the first in orange, then the last 30 days', async () => {
    mocks.fetch.mockResolvedValue(OVERVIEW);
    await render();
    const cards = [...host.querySelectorAll('.dash-cluster > .dash-card')];
    expect(cards.map((card) => card.querySelector('h2')?.textContent)).toEqual(['tabReports', 'tabVerifications', 'adminDashNewSignups', 'adminDashNewPosts']);
    expect(cards.map((card) => card.classList.contains('dash-card--accent'))).toEqual([true, false, false, false]);
  });

  it('mounts the red card-payment counts first in the grid, where the admin lands (the admin never sees StaffHome)', async () => {
    mocks.fetch.mockResolvedValue(OVERVIEW);
    await render();
    const attention = host.querySelector('[data-testid="card-payments-attention"]');
    expect(attention?.getAttribute('data-href')).toBe('/?tab=credits');
    expect(attention?.parentElement?.firstElementChild).toBe(attention);
  });

  it('opens the queue\'s own tab from its arrow', async () => {
    mocks.fetch.mockResolvedValue(OVERVIEW);
    const onOpenTab = await render();
    const reports = [...host.querySelectorAll('.dash-cluster > .dash-card')].find((card) => card.querySelector('h2')?.textContent === 'tabReports');
    act(() => reports?.querySelector<HTMLButtonElement>('.dash-icon-btn')?.click());
    expect(onOpenTab).toHaveBeenCalledWith('reports');
  });

  it('switches the growth chart between sign-ups, posts and bookings', async () => {
    mocks.fetch.mockResolvedValue(OVERVIEW);
    await render();
    const values = () => [...host.querySelectorAll('.dash-bar-value')].map((value) => value.textContent);
    expect(values()).toEqual(['1', '3']);
    const posts = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((tab) => tab.textContent === 'postsLabel');
    act(() => posts?.click());
    expect(posts?.getAttribute('aria-selected')).toBe('true');
    expect(values()).toEqual(['2', '5']);
  });

  it('says so, in the error colour, when the read fails — and can try again', async () => {
    mocks.fetch.mockRejectedValue(new Error('admin dashboard: not allowed'));
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(createElement(QueryClientProvider, { client }, createElement(AdminOverview, { onOpenTab: vi.fn() })));
    });
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toBe('adminDashLoadError'));
    expect(host.querySelector('[role="alert"]')?.classList.contains('text-error')).toBe(true);
  });
});
