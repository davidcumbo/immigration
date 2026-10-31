import { describe, expect, it } from 'vitest';
import { requireOverviewShape, type PathsAdminOverview } from './pathsAdminClient';

const OVERVIEW: PathsAdminOverview = {
  since: '2026-10-01T00:00:00Z',
  days: 30,
  signals: { today: 1, last_7d: 2, in_range: 3, active_users: 4, active_users_7d: 5 },
  intent: { low_users: 1, medium_users: 1, high_users: 1, total_users: 3, total_intents: 3, active_intents: 2 },
  surfaces: {
    contextual: { impressions: 1, opens: 1, ctr: 1 },
    personalized: { impressions: 1, opens: 1, dismissals: 0, ctr: 1, dismissal_rate: 0 },
    related_videos: { impressions: 1, clicks: 1, ctr: 1 },
    video: { opens: 1, watches: 1, quick_abandons: 0 },
  },
  actions: { path_action_clicks: 1, jobs: 0, accommodation: 0, specialists: 0, communities: 0, events: 0 },
};

describe('the Paths overview the console reads', () => {
  it('passes the shape the observability function returns', () => {
    expect(requireOverviewShape(OVERVIEW)).toBe(OVERVIEW);
  });

  it('refuses the earlier thin shape that crashed the tab (paths, events, intent_health, content_graph)', () => {
    const thin = { since: '2026-10-01T00:00:00Z', paths: [], events: [], intent_health: [], content_graph: {} };
    expect(() => requireOverviewShape(thin as unknown as PathsAdminOverview)).toThrow(/unexpected shape/);
  });

  it('refuses an empty answer and a part that is not an object', () => {
    expect(() => requireOverviewShape(null as unknown as PathsAdminOverview)).toThrow();
    expect(() => requireOverviewShape({ ...OVERVIEW, signals: null } as unknown as PathsAdminOverview)).toThrow();
  });
});
