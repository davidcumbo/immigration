/**
 * OS/browser popups for in-app notifications while the web app is open —
 * same Notification API pattern as story/short publish alerts (PublishTray).
 *
 * Gated by Settings › Notificações › push (and muted categories). Native FCM
 * is gated server-side by notification_wanted; this is the browser half.
 */
import { mediaSrc } from './platform';
import { notificationCategory } from './notificationCategory';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  fetchNotificationPreferences,
  type NotificationPreferences,
} from './notificationPreferencesClient';
import {
  notificationAlertFromBroadcast,
  subscribeNotificationArrivals,
  type NotificationBroadcastAlert,
} from './notificationBroadcast';

let prefs: NotificationPreferences = DEFAULT_NOTIFICATION_PREFERENCES;
let prefsLoaded = false;
let started = false;

const shown = new Set<string>();

export function cacheNotificationPreferences(next: NotificationPreferences): void {
  prefs = next;
  prefsLoaded = true;
}

export function clearNotificationPreferencesCache(): void {
  prefs = DEFAULT_NOTIFICATION_PREFERENCES;
  prefsLoaded = false;
}

async function ensurePrefs(): Promise<NotificationPreferences> {
  if (prefsLoaded) return prefs;
  const outcome = await fetchNotificationPreferences();
  if (outcome.status === 'ok') {
    cacheNotificationPreferences(outcome.preferences);
  } else {
    // Fail open like the DB default (everything on) only when prefs are unavailable;
    // a failed fetch keeps the last cache / defaults without flipping the switch falsely.
    prefsLoaded = true;
  }
  return prefs;
}

function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && typeof Notification !== 'undefined';
}

function showAlert(alert: NotificationBroadcastAlert): void {
  if (!notificationsSupported()) return;
  if (Notification.permission !== 'granted') return;
  // Same rule as PublishTray: only when the tab is not what the member is looking at.
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') return;
  if (shown.has(alert.id)) return;
  shown.add(alert.id);
  if (shown.size > 200) {
    const first = shown.values().next().value;
    if (first) shown.delete(first);
  }

  const title = alert.title || 'HIMMIH TRIP';
  const body = alert.content || undefined;
  const options: NotificationOptions = {
    body,
    tag: `himmih-notif-${alert.id}`,
    icon: mediaSrc('/icons/icon-192.png'),
    data: { url: alert.linkPath || '/notifications', notificationId: alert.id },
  };

  try {
    const notification = new Notification(title, options);
    notification.onclick = () => {
      try {
        window.focus();
        const path = alert.linkPath && alert.linkPath.startsWith('/') ? alert.linkPath : '/notifications';
        window.location.assign(path);
      } finally {
        notification.close();
      }
    };
  } catch {
    void navigator.serviceWorker?.ready
      .then((registration) => registration.showNotification(title, options))
      .catch(() => undefined);
  }
}

async function onArrival(id: string, message?: { payload?: unknown }): Promise<void> {
  const current = await ensurePrefs();
  if (!current.push) return;

  const alert = notificationAlertFromBroadcast(message ?? null);
  if (!alert || alert.id !== id) return;
  if (current.muted.includes(notificationCategory(alert.type))) return;
  showAlert(alert);
}

/**
 * Start once per session after the notification channel is open.
 * Arrivals without display fields (legacy id-only) are ignored for popups;
 * the in-app list still refreshes via subscribeNotificationArrivals.
 */
export function startBrowserNotificationAlerts(): () => void {
  if (started) return () => {};
  started = true;
  void ensurePrefs();

  const stop = subscribeNotificationArrivals((id, message) => {
    void onArrival(id, message);
  });

  return () => {
    stop();
    started = false;
    shown.clear();
  };
}

/** Whether Settings › push currently allows a browser OS popup (cached). */
export function browserPushAllowed(): boolean {
  return prefs.push;
}

/** Test helpers */
export const __browserNotifTest = {
  reset() {
    started = false;
    prefsLoaded = false;
    prefs = DEFAULT_NOTIFICATION_PREFERENCES;
    shown.clear();
  },
  showAlert,
  onArrival,
};
