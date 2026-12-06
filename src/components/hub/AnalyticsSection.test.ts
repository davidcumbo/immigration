// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({ fetchHubAnalytics: vi.fn() }));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' }, session: null }) }));
vi.mock('../../lib/professionalHub', () => ({
  fetchHubAnalytics: mocks.fetchHubAnalytics,
  hubQueryKeys: { analytics: (userId: string) => ['professional-hub', 'analytics', userId] },
}));

import { AnalyticsSection } from './AnalyticsSection';

const ANALYTICS = {
  followers: 12,
  posts: 3,
  services: 1,
  bookings_total: 8,
  bookings_approved: 6,
  bookings_pending: 2,
  distinct_clients: 5,
  reviews_count: 4,
  rating: 4.5,
  bookings_by_month: [
    { month: '2026-08', total: 2, approved: 2 },
    { month: '2026-09', total: 2, approved: 1 },
    { month: '2026-10', total: 4, approved: 3 },
  ],
  shorts: 2,
  stories: 1,
  posts_this_week: 1,
  stories_this_week: 0,
  comments_this_week: 2,
  unanswered_comments: 0,
  views: 1200,
  views_28d: 900,
  views_7d: 200,
  views_today: 10,
  views_prev_28d: 400,
  engagement: 80,
  engagement_28d: 50,
  engagement_prev_28d: 20,
  follows_28d: 3,
  follows_prev_28d: 1,
  latest_post: null,
  unanswered_comment_rows: [],
  appointments_this_week: [],
};

let host: HTMLDivElement;
let root: Root;

async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function renderAnalytics(): Promise<void> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(createElement(QueryClientProvider, { client }, createElement(AnalyticsSection)));
  });
  await settle();
}

/** A card of the page, found by its title. */
function card(title: string): HTMLElement {
  const heading = Array.from(host.querySelectorAll('.dash-card h2')).find((node) => node.textContent === title);
  const found = heading?.closest<HTMLElement>('.dash-card');
  if (!found) throw new Error(`no card ${title}`);
  return found;
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("the specialist's analytics (deep view — home owns the main figures)", () => {
  it('keeps confirmation rate and the funnel, and does not repeat Views / chart / rating', async () => {
    mocks.fetchHubAnalytics.mockResolvedValue(ANALYTICS);
    await renderAnalytics();
    const confirmed = card('hubDashConfirmRate');
    expect(confirmed.textContent).toContain('6 / 8');
    expect(confirmed.querySelector('.dash-ring')?.getAttribute('aria-label')).toBe('75%');
    const steps = Array.from(card('hubFunnel').querySelectorAll('[role="progressbar"]'));
    expect(steps.map((step) => [step.getAttribute('aria-label'), step.getAttribute('aria-valuenow')])).toEqual([
      ['hubFunnelFollowers', '12'], ['hubFunnelClients', '5'], ['hubFunnelBookings', '8'], ['hubFunnelApproved', '6'],
    ]);
    expect(host.textContent).toContain('hubCreatorViewsNote');
    // Moved to Overview — must not repeat here.
    expect(host.querySelector('.dash-bars')).toBeNull();
    expect(Array.from(host.querySelectorAll('.dash-card-title')).map((node) => node.textContent)).toEqual([
      'hubDashConfirmRate',
      'hubFunnel',
    ]);
  });

  it('says in red that the figures could not be read, and reads them again on request', async () => {
    mocks.fetchHubAnalytics.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(ANALYTICS);
    await renderAnalytics();
    expect(host.querySelector('[role="alert"]')?.className).toContain('text-error');
    const retry = Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'retry');
    await act(async () => {
      retry?.click();
    });
    await settle();
    expect(card('hubFunnel').textContent).toContain('12');
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});
