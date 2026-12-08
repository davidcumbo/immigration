// Event create + monetization — UX mirror of events_insert and enforce_event_monetization (DB).

export type EventPermissionProfile = {
  id?: string | null;
  role?: string | null;
  platform_role?: string | null;
  leadership_country_id?: string | null;
  leadership_city?: string | null;
} | null | undefined;

/** Any signed-in member may create an event (server: events_insert). */
export function canCreateEvent(profile: EventPermissionProfile): boolean {
  return Boolean(profile?.id);
}

/** Contributions / ticket-style collection — admins and community leaders only (server trigger). */
export function canMonetizeEvents(profile: EventPermissionProfile): boolean {
  if (!profile?.id) return false;
  if (profile.role === 'admin') return true;
  return profile.platform_role === 'leader' || profile.platform_role === 'coordinator';
}

/** Country/City leaders create only inside their assignment; everyone else picks freely. */
export function isEventLocationLocked(profile: EventPermissionProfile): boolean {
  if (!profile?.id) return true;
  if (profile.role === 'admin') return false;
  return profile.platform_role === 'leader' || profile.platform_role === 'coordinator';
}