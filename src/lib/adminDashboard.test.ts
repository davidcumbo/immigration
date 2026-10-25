import { describe, expect, it } from 'vitest';
import { changePercent, parseAdminDashboardOverview } from './adminDashboard';

const PAYLOAD = {
  generated_at: '2026-10-25T03:00:00.000+00:00',
  totals: { users: 30, businesses: 9, posts: 24, tourism_posts: 6, services: 8, bookings: 26, groups: 393, memberships: 48 },
  last_30_days: { users: 4, posts: 7, bookings: 3 },
  previous_30_days: { users: 2, posts: 9, bookings: 0 },
  months: [
    { month: '2026-05', users: 1, posts: 2, bookings: 0 },
    { month: '2026-10', users: 3, posts: 5, bookings: 2 },
  ],
  business_status: { active: 9, pending: 1 },
  top_groups: [{ id: 'g1', name: 'Angolanos em Lisboa', members: 12 }],
  top_authors: [{ id: 'u1', name: null, posts: 3 }],
  attention: { approvals: 2, reports: 4, activations: null, verifications: 0 },
};

describe('parseAdminDashboardOverview', () => {
  it('reads the aggregates, keeping a queue the caller may not open as null', () => {
    const overview = parseAdminDashboardOverview(PAYLOAD);
    expect(overview.totals).toEqual({ users: 30, posts: 24, bookings: 26, businesses: 9, tourismPosts: 6, services: 8, groups: 393, memberships: 48 });
    expect(overview.last30Days).toEqual({ users: 4, posts: 7, bookings: 3 });
    expect(overview.months.map((month) => month.month)).toEqual(['2026-05', '2026-10']);
    expect(overview.businessStatus).toEqual({ active: 9, pending: 1 });
    expect(overview.topAuthors).toEqual([{ id: 'u1', name: null, posts: 3 }]);
    expect(overview.attention).toEqual({ approvals: 2, reports: 4, activations: null, verifications: 0 });
  });

  it.each([
    ['a negative count', { ...PAYLOAD, totals: { ...PAYLOAD.totals, users: -1 } }],
    ['a fractional count', { ...PAYLOAD, last_30_days: { ...PAYLOAD.last_30_days, posts: 1.5 } }],
    ['a count sent as text', { ...PAYLOAD, attention: { ...PAYLOAD.attention, reports: '4' } }],
    ['a month that is not YYYY-MM', { ...PAYLOAD, months: [{ month: '2026-13', users: 0, posts: 0, bookings: 0 }] }],
    ['missing totals', { ...PAYLOAD, totals: undefined }],
    ['a list that is not a list', { ...PAYLOAD, top_groups: {} }],
    ['an author without an id', { ...PAYLOAD, top_authors: [{ name: 'X', posts: 1 }] }],
    ['no generation time', { ...PAYLOAD, generated_at: 'yesterday' }],
    ['nothing at all', null],
  ])('refuses %s', (_case, raw) => {
    expect(() => parseAdminDashboardOverview(raw)).toThrow(/admin_dashboard_overview: unexpected/);
  });
});

describe('changePercent', () => {
  it('compares the last 30 days with the 30 before, and says nothing without a base', () => {
    expect(changePercent(12, 10)).toBe(20);
    expect(changePercent(0, 4)).toBe(-100);
    expect(changePercent(5, 0)).toBeNull();
  });
});
