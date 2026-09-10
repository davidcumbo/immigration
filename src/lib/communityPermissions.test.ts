import { describe, expect, it } from 'vitest';
import {
  ASSIGNABLE_ROLES,
  COMMUNITY_PERMISSIONS,
  ROLE_PERMISSIONS,
  assignableBy,
  can,
  cityKey,
  tabPermission,
  visibleTabs,
  type CommunityContext,
  type CommunityRole,
} from './communityPermissions';

// These cover the UI mirror of the authorization matrix. The real boundary is
// enforced in Postgres (community_can / community_role_grants / RLS) and is
// exercised separately against a live database; this suite exists so the UI can
// never drift into *offering* something the server would refuse, and so the
// escalation rules stay explicit.

const ANGOLA = 'country-angola';
const PORTUGAL = 'country-portugal';

function context(role: CommunityRole, overrides: Partial<CommunityContext> = {}): CommunityContext {
  return {
    role,
    permissions: [...ROLE_PERMISSIONS[role]],
    countryId: role === 'country_leader' || role === 'city_leader' ? ANGOLA : null,
    countryName: 'Angola',
    city: role === 'city_leader' ? 'Luanda' : null,
    countries: [],
    events: [],
    contributionsTracked: false,
    ...overrides,
  };
}

describe('cityKey', () => {
  it('folds case, accents and whitespace so one city is one scope', () => {
    expect(cityKey('Luanda')).toBe('luanda');
    expect(cityKey('  LUANDA ')).toBe('luanda');
    expect(cityKey('São  Paulo')).toBe('sao paulo');
  });

  it('treats blank input as no city', () => {
    expect(cityKey('')).toBeNull();
    expect(cityKey('   ')).toBeNull();
    expect(cityKey(null)).toBeNull();
  });
});

describe('role permission matrix', () => {
  it('gives the Global Admin every permission', () => {
    expect(ROLE_PERMISSIONS.global_admin).toHaveLength(COMMUNITY_PERMISSIONS.length);
  });

  it('never grants members or anonymous visitors anything', () => {
    expect(ROLE_PERMISSIONS.member).toHaveLength(0);
    expect(ROLE_PERMISSIONS.anonymous).toHaveLength(0);
  });

  it('reserves country-leader appointment and admin override for the Global Admin', () => {
    for (const role of ['country_leader', 'city_leader', 'organizer', 'member'] as const) {
      expect(ROLE_PERMISSIONS[role]).not.toContain('community.country_leaders.assign');
      expect(ROLE_PERMISSIONS[role]).not.toContain('community.admin.override');
    }
  });

  it('keeps city-leader appointment above the City Leader', () => {
    expect(ROLE_PERMISSIONS.country_leader).toContain('community.city_leaders.assign');
    expect(ROLE_PERMISSIONS.city_leader).not.toContain('community.city_leaders.assign');
  });

  it('keeps an Organizer out of team, incident, report and audit surfaces', () => {
    for (const permission of [
      'community.team.read',
      'community.organizers.assign',
      'community.members.manage',
      'community.incidents.read',
      'community.reports.read',
      'community.audit.read',
    ] as const) {
      expect(ROLE_PERMISSIONS.organizer).not.toContain(permission);
    }
  });

  it('gives Community Help oversight to every leadership level but never an Organizer', () => {
    for (const role of ['global_admin', 'country_leader', 'city_leader'] as const) {
      expect(ROLE_PERMISSIONS[role]).toContain('community.help.read');
      expect(ROLE_PERMISSIONS[role]).toContain('community.help.manage');
    }
    expect(ROLE_PERMISSIONS.organizer).not.toContain('community.help.read');
    expect(ROLE_PERMISSIONS.organizer).not.toContain('community.help.manage');
  });
});

describe('can()', () => {
  it('lets the Global Admin act in any country', () => {
    const admin = context('global_admin');
    expect(can(admin, 'community.members.read', { countryId: PORTUGAL })).toBe(true);
    expect(can(admin, 'community.country_leaders.assign', { countryId: ANGOLA })).toBe(true);
  });

  it('confines a Country Leader to their own country', () => {
    const leader = context('country_leader');
    expect(can(leader, 'community.members.read', { countryId: ANGOLA })).toBe(true);
    expect(can(leader, 'community.members.read', { countryId: PORTUGAL })).toBe(false);
  });

  it('confines a City Leader to their own city', () => {
    const cityLeader = context('city_leader');
    expect(can(cityLeader, 'community.members.read', { countryId: ANGOLA, city: 'Luanda' })).toBe(true);
    expect(can(cityLeader, 'community.members.read', { countryId: ANGOLA, city: '  luanda ' })).toBe(true);
    expect(can(cityLeader, 'community.members.read', { countryId: ANGOLA, city: 'Cabinda' })).toBe(false);
    expect(can(cityLeader, 'community.members.read', { countryId: PORTUGAL, city: 'Luanda' })).toBe(false);
  });

  it('gives an Organizer nothing without an event, and nothing outside their events', () => {
    const organizer = context('organizer', {
      events: [{ id: 'event-a', title: 'A', city: 'Luanda', country_id: ANGOLA, event_date: '2026-09-01' }],
    });
    expect(can(organizer, 'community.attendance.read', { eventId: 'event-a' })).toBe(true);
    expect(can(organizer, 'community.attendance.read', { eventId: 'event-c' })).toBe(false);
    expect(can(organizer, 'community.attendance.read', { countryId: ANGOLA })).toBe(false);
    expect(can(organizer, 'community.members.read')).toBe(false);
  });

  it('gives a plain member nothing at all', () => {
    const member = context('member');
    for (const permission of COMMUNITY_PERMISSIONS) {
      expect(can(member, permission, { countryId: ANGOLA })).toBe(false);
    }
  });

  it('denies everything when there is no context', () => {
    expect(can(null, 'community.dashboard.read')).toBe(false);
    expect(can(undefined, 'community.dashboard.read')).toBe(false);
  });

  it('ignores a permission the server did not issue, even for a leader role', () => {
    // A tampered client could set the role string; the permission list is what
    // the server actually returned, and both have to agree.
    const forged = context('country_leader', { permissions: [] });
    expect(can(forged, 'community.members.read', { countryId: ANGOLA })).toBe(false);
  });
});

describe('assignableBy()', () => {
  it('never lets a role hand out its own level or above', () => {
    expect(assignableBy('global_admin')).toEqual([...ASSIGNABLE_ROLES]);
    expect(assignableBy('country_leader')).toEqual(['city_leader', 'organizer']);
    expect(assignableBy('city_leader')).toEqual(['organizer']);
    expect(assignableBy('organizer')).toEqual([]);
    expect(assignableBy('member')).toEqual([]);
  });

  it('never offers platform admin as an assignable role', () => {
    for (const role of ['global_admin', 'country_leader', 'city_leader'] as const) {
      expect(assignableBy(role)).not.toContain('global_admin' as never);
    }
  });
});

describe('visibleTabs()', () => {
  it('shows the Global Admin every tab', () => {
    expect(visibleTabs(context('global_admin'))).toEqual([
      'overview', 'members', 'team', 'cities', 'events', 'contributions', 'help',
      'communications', 'incidents', 'reports', 'audit',
    ]);
  });

  it('hides the country-level Cities tab from a City Leader', () => {
    expect(visibleTabs(context('city_leader'))).not.toContain('cities');
    expect(visibleTabs(context('country_leader'))).toContain('cities');
  });

  it('limits an Organizer to the event-shaped tabs', () => {
    // Contributions is event-shaped too: an Organizer reviews the participation
    // requests for their own events. Still no country/city-level tabs, and no
    // Help tab — Community Help is never event-scoped.
    expect(visibleTabs(context('organizer'))).toEqual(['overview', 'events', 'contributions']);
    expect(visibleTabs(context('organizer'))).not.toContain('cities');
    expect(visibleTabs(context('organizer'))).not.toContain('audit');
    expect(visibleTabs(context('organizer'))).not.toContain('help');
  });

  it('gives Country and City Leaders the Help tab', () => {
    expect(visibleTabs(context('country_leader'))).toContain('help');
    expect(visibleTabs(context('city_leader'))).toContain('help');
  });

  it('gives members and anonymous visitors no tabs, so the page renders a refusal', () => {
    expect(visibleTabs(context('member'))).toEqual([]);
    expect(visibleTabs(context('anonymous'))).toEqual([]);
    expect(visibleTabs(null)).toEqual([]);
  });

  it('maps every tab to a permission the matrix knows about', () => {
    for (const tab of visibleTabs(context('global_admin'))) {
      expect(COMMUNITY_PERMISSIONS).toContain(tabPermission(tab));
    }
  });
});
