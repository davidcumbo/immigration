import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';

/**
 * The member's notification preferences, through the Worker (worker/account/notifications.ts),
 * which runs the database functions as the member. What is pushed to the phone and sent by
 * e-mail, and the categories muted on both; the list inside the app is never filtered by this.
 */

export const NOTIFICATION_PREFERENCES_ROUTE = '/api/account/notifications';
/** Keep in step with public.notification_categories() (migration 20261106100000) and the Worker. */
export const NOTIFICATION_CATEGORIES = ['bookings', 'journey', 'community', 'business', 'other'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export interface NotificationPreferences {
  push: boolean;
  email: boolean;
  muted: NotificationCategory[];
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = { push: true, email: true, muted: [] };

export type NotificationPreferencesOutcome =
  | { status: 'ok'; preferences: NotificationPreferences }
  /** The migration is not applied yet: the screen shows the switches disabled and says so. */
  | { status: 'unavailable' }
  | { status: 'failed' };

function isCategory(value: unknown): value is NotificationCategory {
  return typeof value === 'string' && (NOTIFICATION_CATEGORIES as readonly string[]).includes(value);
}

/** The Worker's answer, checked field by field: a screen never shows a switch in a state nobody said. */
export function parsePreferencesAnswer(payload: unknown): NotificationPreferences | null {
  const preferences = (payload as { preferences?: unknown } | null)?.preferences;
  if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) return null;
  const { push, email, muted } = preferences as { push?: unknown; email?: unknown; muted?: unknown };
  if (typeof push !== 'boolean' || typeof email !== 'boolean' || !Array.isArray(muted) || !muted.every(isCategory)) return null;
  return { push, email, muted: [...new Set(muted)] };
}

async function call(method: 'GET' | 'PUT', body?: NotificationPreferences): Promise<NotificationPreferencesOutcome> {
  const token = await freshAccessToken();
  if (!token) return { status: 'failed' };
  try {
    const response = await fetch(platformUrl(NOTIFICATION_PREFERENCES_ROUTE), {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      cache: 'no-store',
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 404) return { status: 'unavailable' };
    if (!response.ok) return { status: 'failed' };
    const preferences = parsePreferencesAnswer(await response.json().catch(() => null));
    return preferences ? { status: 'ok', preferences } : { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

export function fetchNotificationPreferences(): Promise<NotificationPreferencesOutcome> {
  return call('GET');
}

export function saveNotificationPreferences(preferences: NotificationPreferences): Promise<NotificationPreferencesOutcome> {
  return call('PUT', preferences);
}
