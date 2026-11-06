// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  overview: {
    data: {
      total_members: 1284, active_members: 1190, new_members_this_month: 63, cities: 9, upcoming_events: 5, past_events: 31,
      community_leaders: 4, organizers: 11, confirmed_participants: 812, qr_attendances: 640, attendance_rate: 78.8,
      confirmed_contributions: 54, contribution_totals: [{ currency: 'EUR', total: 1240.5, count: 41 }], contributions_tracked: true,
    } as Record<string, unknown> | null,
    isLoading: false,
    error: null as unknown,
  },
}));

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../../hooks/queries/useCommunityManagement', () => ({ useCommunityOverview: () => mocks.overview }));
vi.mock('../../lib/communityClient', () => ({ CommunityError: class extends Error {} }));
vi.mock('../Avatar', () => ({ Avatar: () => <span /> }));

import { CommunityOverviewTab } from './CommunityOverviewTab';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const scope = { countryId: 'c-pt', countryName: 'Portugal', city: null };
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (links?: Record<string, () => void>) => act(() => root.render(<MemoryRouter><CommunityOverviewTab scope={scope} links={links} /></MemoryRouter>));
const row = (label: string) => Array.from(host.querySelectorAll('.ui-list-row')).find((r) => r.querySelector('.ui-list-title')?.textContent === label)!;

describe('the community overview as groups of rows', () => {
  it('lists the figures as name-left, number-right rows under two headings', () => {
    render();
    expect(Array.from(host.querySelectorAll('h2.ui-list-heading')).map((h) => h.textContent)).toEqual(['cmVisualSummary', 'cmTabEvents']);
    expect(row('cmTotalMembers').querySelector('.ui-list-value')!.textContent).toBe('1.284');
    expect(row('cmActiveMembers').querySelector('.ui-list-desc')!.textContent).toBe('93%');
    expect(row('cmContributions').querySelector('.ui-list-desc')!.textContent).toContain('1.240,50');
    expect(row('cmQrAttendances').querySelector('.ui-list-desc')!.textContent).toBe('cmAttendanceRate: 78.8%');
    expect(host.querySelector('.ui-card .ui-card')).toBeNull();
  });

  it('draws no chevron where the host gave no way to a screen (the staff console)', () => {
    render();
    expect(host.querySelector('.ui-list-chevron')).toBeNull();
    expect(host.querySelector('button.ui-list-row')).toBeNull();
  });

  it('opens the screen a figure counts, when the host gives the way', () => {
    const members = vi.fn();
    const events = vi.fn();
    render({ members, events });
    expect(row('cmTotalMembers').querySelector('.ui-list-chevron')).not.toBeNull();
    expect(row('cmCitiesCount').querySelector('.ui-list-chevron')).toBeNull();
    act(() => row('cmTotalMembers').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    act(() => row('cmUpcomingEvents').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(members).toHaveBeenCalledTimes(1);
    expect(events).toHaveBeenCalledTimes(1);
  });

  it('says the figures are not available instead of drawing zeros', () => {
    mocks.overview.data = null;
    render();
    expect(host.querySelector('.ui-card.ui-empty')!.textContent).toContain('cmForbidden');
  });
});
