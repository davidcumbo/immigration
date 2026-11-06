/**
 * The terms a service and a quote share: the lengths a session may have, in minutes, and the units a
 * turnaround is counted in. The database's CHECKs hold the same values (services, panfilo_quotes).
 *
 * Pure on purpose: the Worker bundles the modules that import this one (src/lib/panfiloQuotes.ts for
 * the quote tools), so nothing here may reach the Supabase client the catalogue module carries —
 * serviceCatalog.ts re-exports these for the screens.
 */
export const SESSION_MINUTE_OPTIONS = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240] as const;
export type SessionMinutes = (typeof SESSION_MINUTE_OPTIONS)[number];

export const TURNAROUND_UNITS = ['days', 'weeks', 'months'] as const;
export type TurnaroundUnit = (typeof TURNAROUND_UNITS)[number];
