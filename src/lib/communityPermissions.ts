// Community Management permission model — the UX mirror of the database's
// authorization matrix.
//
// IMPORTANT: nothing in this file is a security boundary. The server decides
// access in public.community_role_grants() / public.community_can(); this copy
// exists only so the interface can hide controls a user could not use anyway.
// Every list here must stay in step with
// supabase/migrations/20260821120000_community_management_core.sql.

export const COMMUNITY_ROLES = [
  'global_admin',
  'country_leader',
  'city_leader',
  'organizer',
  'member',
  'anonymous',
] as const;

export type CommunityRole = (typeof COMMUNITY_ROLES)[number];

export const COMMUNITY_PERMISSIONS = [
  'community.dashboard.read',
  'community.members.read',
  'community.members.manage',
  'community.team.read',
  'community.organizers.assign',
  'community.city_leaders.assign',
  'community.country_leaders.assign',
  'community.events.read',
  'community.attendance.read',
  'community.contributions.read',
  'community.contributions.manage',
  'community.help.read',
  'community.help.manage',
  'community.communications.send',
  'community.incidents.read',
  'community.incidents.manage',
  'community.reports.read',
  'community.reports.create',
  'community.audit.read',
  'community.admin.override',
] as const;

export type Permission = (typeof COMMUNITY_PERMISSIONS)[number];

/** Roles that can be handed out through Community Management. Platform admin is
 *  deliberately not one of them — it is granted through `user_roles`. */
export const ASSIGNABLE_ROLES = ['country_leader', 'city_leader', 'organizer'] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export type CommunityScope = {
  countryId: string | null;
  city: string | null;
};

export interface CommunityContext {
  role: CommunityRole;
  permissions: Permission[];
  countryId: string | null;
  countryName: string | null;
  city: string | null;
  countries: { id: string; name: string }[];
  events: {
    id: string;
    title: string;
    city: string;
    country_id: string;
    event_date: string;
  }[];
  /** False until a contribution store exists on the platform — see the report tab. */
  contributionsTracked: boolean;
}

/** Mirror of public.community_role_grants(). Used for tests and for reasoning
 *  about a role in the abstract (e.g. the Team tab explaining what a role can do);
 *  live checks should prefer `can()` against the server-issued context. */
export const ROLE_PERMISSIONS: Record<CommunityRole, readonly Permission[]> = {
  global_admin: COMMUNITY_PERMISSIONS,
  country_leader: [
    'community.dashboard.read',
    'community.members.read',
    'community.members.manage',
    'community.team.read',
    'community.organizers.assign',
    'community.city_leaders.assign',
    'community.events.read',
    'community.attendance.read',
    'community.contributions.read',
    'community.contributions.manage',
    'community.help.read',
    'community.help.manage',
    'community.communications.send',
    'community.incidents.read',
    'community.incidents.manage',
    'community.reports.read',
    'community.reports.create',
    'community.audit.read',
  ],
  city_leader: [
    'community.dashboard.read',
    'community.members.read',
    'community.members.manage',
    'community.team.read',
    'community.organizers.assign',
    'community.events.read',
    'community.attendance.read',
    'community.contributions.read',
    'community.contributions.manage',
    'community.help.read',
    'community.help.manage',
    'community.communications.send',
    'community.incidents.read',
    'community.incidents.manage',
    'community.reports.read',
    'community.reports.create',
    'community.audit.read',
  ],
  organizer: [
    'community.dashboard.read',
    'community.members.read',
    'community.events.read',
    'community.attendance.read',
    'community.contributions.read',
    'community.contributions.manage',
    'community.communications.send',
  ],
  member: [],
  anonymous: [],
};

/**
 * Does this context hold `permission`, optionally for a specific scope?
 *
 * The scope check here is the same containment rule the database applies, so the
 * UI and the server agree about what to show — but a `true` from this function
 * only means "render the control". The RPC behind that control re-derives the
 * caller's role and scope from database state and will refuse regardless.
 */
export function can(
  context: CommunityContext | null | undefined,
  permission: Permission,
  target?: Partial<CommunityScope> & { eventId?: string | null },
): boolean {
  if (!context) return false;
  if (!context.permissions.includes(permission)) return false;

  switch (context.role) {
    case 'global_admin':
      return true;

    case 'country_leader':
      if (!context.countryId) return false;
      if (target?.countryId && target.countryId !== context.countryId) return false;
      return true;

    case 'city_leader': {
      if (!context.countryId) return false;
      if (target?.countryId && target.countryId !== context.countryId) return false;
      if (target?.city && cityKey(target.city) !== cityKey(context.city)) return false;
      return true;
    }

    case 'organizer':
      // Strictly event-scoped: without an event there is nothing to allow.
      if (!target?.eventId) return false;
      return context.events.some((event) => event.id === target.eventId);

    default:
      return false;
  }
}

/** Mirror of public.community_city_key() — cities are free text on this
 *  platform, so "Luanda", "luanda " and "LUANDA" must compare equal. */
export function cityKey(city: string | null | undefined): string | null {
  if (!city) return null;
  const normalized = city
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return normalized || null;
}

/** Which roles a given role may hand out. Read as: assigning upward is never
 *  possible, and platform admin is not on any of these lists. */
export function assignableBy(role: CommunityRole): AssignableRole[] {
  switch (role) {
    case 'global_admin':
      return ['country_leader', 'city_leader', 'organizer'];
    case 'country_leader':
      return ['city_leader', 'organizer'];
    case 'city_leader':
      return ['organizer'];
    default:
      return [];
  }
}

export const COMMUNITY_TABS = [
  'overview',
  'members',
  'team',
  'cities',
  'events',
  'contributions',
  'help',
  'communications',
  'incidents',
  'reports',
  'audit',
] as const;

export type CommunityTab = (typeof COMMUNITY_TABS)[number];

const TAB_PERMISSION: Record<CommunityTab, Permission> = {
  overview: 'community.dashboard.read',
  members: 'community.members.read',
  team: 'community.team.read',
  cities: 'community.dashboard.read',
  events: 'community.events.read',
  contributions: 'community.contributions.read',
  help: 'community.help.read',
  communications: 'community.communications.send',
  incidents: 'community.incidents.read',
  reports: 'community.reports.read',
  audit: 'community.audit.read',
};

/** Tabs this context may open. An Organizer only ever gets the event-shaped
 *  ones — there is no country or city dimension to their access, and Help
 *  Requests are never event-scoped, so Organizers never see that tab. */
export function visibleTabs(context: CommunityContext | null | undefined): CommunityTab[] {
  if (!context) return [];
  // An Organizer reviews the requests for their own events, so Contributions is
  // one of the event-shaped tabs they get.
  const organizerTabs: CommunityTab[] = ['overview', 'events', 'contributions'];
  return COMMUNITY_TABS.filter((tab) => {
    if (!context.permissions.includes(TAB_PERMISSION[tab])) return false;
    if (context.role === 'organizer') return organizerTabs.includes(tab);
    // The Cities tab is a country-level view; a City Leader already sees their
    // one city everywhere else.
    if (tab === 'cities' && context.role === 'city_leader') return false;
    return true;
  });
}

export function tabPermission(tab: CommunityTab): Permission {
  return TAB_PERMISSION[tab];
}
