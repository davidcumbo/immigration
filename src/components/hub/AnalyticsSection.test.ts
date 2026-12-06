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

const EMPTY = {
  ...ANALYTICS,
  followers: 0,
  distinct_clients: 0,
  bookings_total: 0,
  bookings_approved: 0,
  bookings_pending: 0,
  reviews_count: 0,
  rating: null,
  bookings_by_month: [],
  views: 0,
  engagement: 0,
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
  // The figures count up from 0 unless the reader asked for less motion: here they show their value at once.
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('the specialist\'s analytics', () => {
  it('shows the four figures, the pending one in orange while bookings wait', async () => {
    mocks.fetchHubAnalytics.mockResolvedValue(ANALYTICS);
    await renderAnalytics();
    expect(card('hubCreatorViews').querySelector('.dash-figure')?.textContent).toBe('1200');
    expect(card('hubCreatorEngagement').querySelector('.dash-figure')?.textContent).toBe('80');
    expect(card('hubFunnelFollowers').querySelector('.dash-figure')?.textContent).toBe('12');
    const pending = card('bookingStatusPending');
    expect(pending.querySelector('.dash-figure')?.textContent).toBe('2');
    expect(pending.classList.contains('dash-card--accent')).toBe(true);
    expect(card('hubFunnelFollowers').classList.contains('dash-card--accent')).toBe(false);
  });

  it('draws the bookings month by month, with how the latest month compares with the one before', async () => {
    mocks.fetchHubAnalytics.mockResolvedValue(ANALYTICS);
    await renderAnalytics();
    const bars = card('hubBookingsByMonth');
    expect(Array.from(bars.querySelectorAll('.dash-bar-value')).map((value) => value.textContent)).toEqual(['2', '2', '4']);
    // 4 against 2: up a hundred per cent, in green.
    expect(bars.querySelector('.dash-delta--up')?.textContent).toBe('+100%');
  });

  it('shows the rating on its meter, how many bookings were confirmed, and the path to a confirmed booking', async () => {
    mocks.fetchHubAnalytics.mockResolvedValue(ANALYTICS);
    await renderAnalytics();
    const rating = card('hubRating');
    expect(rating.textContent).toContain('4,5');
    expect(rating.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('4.5');
    expect(rating.textContent).toContain('4 hubReviews');
    const confirmed = card('hubDashConfirmRate');
    expect(confirmed.textContent).toContain('6 / 8');
    expect(confirmed.querySelector('.dash-ring')?.getAttribute('aria-label')).toBe('75%');
    const steps = Array.from(card('hubFunnel').querySelectorAll('[role="progressbar"]'));
    expect(steps.map((step) => [step.getAttribute('aria-label'), step.getAttribute('aria-valuenow')])).toEqual([
      ['hubFunnelFollowers', '12'], ['hubFunnelClients', '5'], ['hubFunnelBookings', '8'], ['hubFunnelApproved', '6'],
    ]);
  });

  it('explains what views include, now that content views are measured', async () => {
    mocks.fetchHubAnalytics.mockResolvedValue(ANALYTICS);
    await renderAnalytics();
    expect(host.textContent).toContain('hubCreatorViewsNote');
    expect(host.textContent).not.toContain('hubViewsNotMeasured');
  });

  it('says so when there is nothing to draw yet: no bookings, no rating', async () => {
    mocks.fetchHubAnalytics.mockResolvedValue(EMPTY);
    await renderAnalytics();
    expect(card('hubBookingsByMonth').textContent).toContain('hubNoBookingsYet');
    expect(card('hubBookingsByMonth').querySelector('.dash-delta')).toBeNull();
    expect(card('hubRating').querySelector('.dash-figure')?.textContent).toBe('—');
    expect(card('bookingStatusPending').classList.contains('dash-card--accent')).toBe(false);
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
    expect(card('hubFunnelFollowers').querySelector('.dash-figure')?.textContent).toBe('12');
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});
