// @vitest-environment jsdom
import React, { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mocks = vi.hoisted(() => ({
  fetchHubOverview: vi.fn(),
  fetchHubAnalytics: vi.fn(),
  fetchHubFinance: vi.fn(),
  fetchMyServices: vi.fn(),
  openMessages: vi.fn(),
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../lib/AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' }, session: null }) }));
vi.mock('../../lib/professionalHub', async (importOriginal) => ({
  HUB_SECTIONS: (await importOriginal<typeof import('../../lib/professionalHub')>()).HUB_SECTIONS,
  fetchHubOverview: mocks.fetchHubOverview,
  fetchHubAnalytics: mocks.fetchHubAnalytics,
  fetchHubFinance: mocks.fetchHubFinance,
  hubQueryKeys: {
    overview: (userId: string) => ['professional-hub', 'overview', userId],
    analytics: (userId: string) => ['professional-hub', 'analytics', userId],
    finance: (userId: string) => ['professional-hub', 'finance', userId],
  },
}));
vi.mock('../../lib/serviceCatalog', () => ({ fetchMyServices: mocks.fetchMyServices }));
vi.mock('../../lib/desktopMessages', () => ({ openMessages: mocks.openMessages }));
vi.mock('../Avatar', () => ({ Avatar: () => createElement('span') }));

import type { HubSection } from '../../lib/professionalHub';
import { OverviewSection } from './OverviewSection';

const BUSINESS = {
  id: 'biz-1',
  owner_id: 'viewer-1',
  name: 'Ana',
  business_name: null,
  categories: null,
  category: null,
  is_verified: true,
  public_id: null,
  logo_url: null,
  address: null,
  email: null,
  phone: null,
  continent_id: null,
  country_id: null,
  admin_message: null,
  deactivated_until: null,
  status: 'active',
};

const OVERVIEW = {
  todayAppointments: 0,
  pendingRequests: 0,
  panfiloOpen: 0,
  upcomingAppointments: [],
  activeClients: 0,
  newLeads: 0,
  servicesCount: 0,
  rating: null,
  reviewsCount: 0,
};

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
  stories_this_week: 1,
  comments_this_week: 3,
  unanswered_comments: 2,
  views: 12165,
  views_28d: 12165,
  views_7d: 400,
  views_today: 12,
  views_prev_28d: 8000,
  engagement: 929,
  engagement_28d: 929,
  engagement_prev_28d: 464,
  follows_28d: 15,
  follows_prev_28d: 2,
  latest_post: {
    id: 'post-1',
    title: 'Massive Terminal',
    content: 'Construction',
    image_url: null,
    youtube_url: null,
    background_id: null,
    created_at: '2026-12-06T09:14:00.000Z',
    likes_count: 1,
    comments_count: 2,
    views_count: 5,
  }, // no image → text tile preview (hubLatestPostPreview)
  unanswered_comment_rows: [
    {
      id: 'c-1',
      content: 'Karibuni Canada guys',
      created_at: '2026-11-29T10:00:00.000Z',
      post_id: 'post-1',
      author_name: 'Lameki Falimu',
      author_avatar: null,
    },
  ],
  appointments_this_week: [],
};

const FINANCE = {
  currencyTotals: [{ currency: 'EUR', monthTotal: 300, allTimeTotal: 900, monthBookings: 3, expectedTotal: 120 }],
  freeBookings: 0,
  recent: [],
};

let host: HTMLDivElement;
let root: Root;

async function renderOverview(onNavigate: (section: HubSection) => void = () => undefined): Promise<void> {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(createElement(
      QueryClientProvider,
      { client },
      createElement(MemoryRouter, null, createElement(OverviewSection, { business: BUSINESS, displayName: 'Ana', publicHref: '/profile', onNavigate })),
    ));
  });
  for (let turn = 0; turn < 5; turn += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

function myServices(ready: boolean, status: 'active' | 'pending') {
  return {
    businessId: 'biz-1',
    ready,
    videoAvailable: false,
    services: ready && status === 'active' ? [{ id: 's-1', title: 'Consulta', status: 'active' }] : [],
    currencies: [],
  };
}

beforeEach(() => {
  mocks.fetchHubAnalytics.mockResolvedValue(ANALYTICS);
  mocks.fetchHubFinance.mockResolvedValue(FINANCE);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  vi.clearAllMocks();
});

describe('the setup checklist', () => {
  it('shows until the schedule is ready and a service is approved, and sends the specialist to the step', async () => {
    mocks.fetchHubOverview.mockResolvedValue(OVERVIEW);
    mocks.fetchMyServices.mockResolvedValue(myServices(false, 'pending'));
    const navigated: HubSection[] = [];
    await renderOverview((section) => navigated.push(section));
    expect(host.textContent).toContain('setupChecklistTitle');
    expect(host.textContent).toContain('setupStepApprovedDesc');
    const action = Array.from(host.querySelectorAll('button')).find((node) => node.textContent === 'setupStepScheduleAction');
    await act(async () => {
      action?.click();
    });
    expect(navigated).toEqual(['availability']);
  });

  it('is gone once the schedule is ready and a service is approved', async () => {
    mocks.fetchHubOverview.mockResolvedValue(OVERVIEW);
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    await renderOverview();
    expect(host.textContent).not.toContain('setupChecklistTitle');
  });
});

describe('the Creator Dashboard shell', () => {
  it('draws the pills, This week rings, Analytics, Content, Community, Services, Monetize and Other', async () => {
    mocks.fetchHubOverview.mockResolvedValue({ ...OVERVIEW, rating: 4.5, reviewsCount: 4 });
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    await renderOverview();
    expect(host.querySelector('[role="tablist"]')).not.toBeNull();
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(5);
    expect(host.textContent).toContain('hubCreatorThisWeek');
    expect(host.querySelector('#hub-creator-analytics')).not.toBeNull();
    expect(host.querySelector('#hub-creator-content')).not.toBeNull();
    expect(host.querySelector('#hub-creator-community')).not.toBeNull();
    expect(host.querySelector('#hub-creator-services')).not.toBeNull();
    expect(host.querySelector('#hub-creator-monetize')).not.toBeNull();
    expect(host.querySelectorAll('.dash-creator-week-item')).toHaveLength(3);
    expect(host.textContent).toContain('hubCreatorWeekBookings');
    expect(host.querySelector('.dash-creator-week')?.textContent).not.toContain('comments');
    // Period metrics only (4) — Pending is a funnel row, not a standalone card.
    expect(host.querySelectorAll('.dash-creator-metric')).toHaveLength(4);
    expect(host.querySelector('.dash-creator-analytics-extra')).not.toBeNull();
    expect(host.querySelector('.dash-creator-metric--pending')).toBeNull();
    expect(host.querySelector('.dash-creator-profile-name')?.querySelector('svg.verified-badge')).not.toBeNull();
    expect(host.querySelector('.dash-creator-rating')?.textContent).toMatch(/hubReviews/);
    expect(host.querySelector('.dash-creator-followers')).toBeNull();
    expect(host.textContent).toContain('hubBookingsByMonth');
    expect(host.querySelector('.dash-creator-analytics-extra')?.textContent).not.toContain('hubRating');
    expect(host.textContent).toContain('hubDashConfirmRate');
    expect(host.textContent).toContain('hubFunnel');
    expect(host.querySelector('.dash-creator-analytics-extra')?.textContent).not.toContain('hubFunnelFollowers');
    expect(host.querySelector('.dash-creator-analytics-extra .dash-bars')).not.toBeNull();
    expect(host.querySelector('.dash-creator-analytics-extra .dash-ring')).not.toBeNull();
    // Before Última publicação / Content.
    const extra = host.querySelector('.dash-creator-analytics-extra');
    const content = host.querySelector('#hub-creator-content');
    expect(extra && content && Boolean(extra.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    expect(host.querySelector('.dash-creator-content')).not.toBeNull();
    expect(host.querySelectorAll('.dash-creator-stack-card')).toHaveLength(3);
    expect(host.querySelector('.dash-creator-latest-foot')).not.toBeNull();
    expect(host.querySelector('.dash-creator-latest-face')).not.toBeNull();
    expect(host.querySelector('.dash-creator-latest-media--text')).not.toBeNull();
    expect(host.querySelector('.dash-creator-latest-media--text')?.textContent).toContain('Massive Terminal');
    expect(host.textContent).toContain('hubCreatorViews');
    expect(host.textContent).toContain('hubCreatorEngagement');
    expect(host.querySelector('#hub-creator-content')?.textContent).not.toContain('hubCreatorApproxEarnings');
    expect(host.querySelector('.dash-creator-rail')).not.toBeNull();
    expect(host.querySelector('.dash-creator-other')).not.toBeNull();
    expect(host.textContent).toContain('€');
    // 4 bookings this month against 2 the month before → +100% on the Analytics delta.
    expect(host.textContent).toContain('↑ 100%');
  });

  it('opens My Page when the specialist name at the top is pressed', async () => {
    mocks.fetchHubOverview.mockResolvedValue(OVERVIEW);
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    const onNavigate = vi.fn();
    await renderOverview(onNavigate);
    act(() => {
      host.querySelector('.dash-creator-profile-name')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onNavigate).toHaveBeenCalledWith('mypage');
  });

  it('still shows the tools when analytics and revenue cannot be read', async () => {
    mocks.fetchHubOverview.mockResolvedValue({ ...OVERVIEW, activeClients: 3 });
    mocks.fetchHubAnalytics.mockRejectedValue(new Error('offline'));
    mocks.fetchHubFinance.mockRejectedValue(new Error('offline'));
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    await renderOverview();
    expect(host.querySelector('nav[aria-label="hubNavLabel"]')?.querySelectorAll('button').length).toBeGreaterThan(5);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
});

describe('community rows and tools', () => {
  it('lists unanswered comments with relative time in Community', async () => {
    mocks.fetchHubOverview.mockResolvedValue(OVERVIEW);
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    await renderOverview();
    expect(host.textContent).toContain('Lameki Falimu');
    expect(host.textContent).toContain('Karibuni Canada guys');
    expect(host.querySelectorAll('.dash-creator-community-row')).toHaveLength(1);
  });

  it('keeps pending booking requests in the updates banner, not Community', async () => {
    mocks.fetchHubOverview.mockResolvedValue({ ...OVERVIEW, pendingRequests: 2 });
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    await renderOverview();
    expect(host.textContent).toContain('hubCreatorUpdates');
    expect(host.textContent).not.toContain('hubPendingRequestMany');
    expect(host.querySelectorAll('.dash-creator-community-row')).toHaveLength(1);
  });

  it('keeps open Panfilo.ai requests on the Monetize rail and in updates, not Community', async () => {
    mocks.fetchHubOverview.mockResolvedValue({ ...OVERVIEW, panfiloOpen: 2 });
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    await renderOverview();
    expect(host.textContent).toContain('2 panfiloInboxPendingMany');
    expect(host.textContent).toContain('hubCreatorUpdates');
    expect(host.querySelectorAll('.dash-creator-community-row')).toHaveLength(1);
  });

  it('keeps this week’s appointments under Services, not Community', async () => {
    mocks.fetchHubOverview.mockResolvedValue(OVERVIEW);
    mocks.fetchHubAnalytics.mockResolvedValue({
      ...ANALYTICS,
      appointments_this_week: [{
        id: 'a-1',
        status: 'approved',
        starts_at: '2026-12-07T09:30:00.000Z',
        ends_at: '2026-12-07T10:30:00.000Z',
        time_zone: 'Europe/Lisbon',
        zone_assumed: false,
        mode: 'standard',
        client_id: 'c-1',
        client_name: 'Bruno',
        client_avatar: null,
        service_title: 'Consulta',
      }],
    });
    mocks.fetchMyServices.mockResolvedValue(myServices(true, 'active'));
    await renderOverview();
    const community = host.querySelector('#hub-creator-community');
    const services = host.querySelector('#hub-creator-services');
    expect(community?.textContent).toContain('Lameki Falimu');
    expect(community?.textContent).not.toContain('Bruno');
    expect(services?.textContent).toContain('Bruno');
    expect(services?.textContent).toContain('Consulta');
  });
});
