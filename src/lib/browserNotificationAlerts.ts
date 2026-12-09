/**
 * OS/browser popups for in-app notifications while the web app is open —
 * same Notification API pattern as story/short publish alerts (PublishTray).
 *
 * Platform notification popups are gated ONLY by push_wanted on the broadcast,
 * which is public.notification_wanted(user, type, 'push') at insert — the same
 * path native FCM uses (push_enabled + muted categories). No parallel client
 * prefs / category mute invent.
 *
 * PublishTray local publish alerts (not notification rows) still need the
 * Settings › push switch: that is push_enabled on notification_preferences,
 * the same column notification_wanted reads.
 */
import { mediaSrc } from './platform';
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

/** Mirror of notification_preferences.push_enabled for local (non-row) publish alerts. */
let pushEnabled = DEFAULT_NOTIFICATION_PREFERENCES.push;
let pushEnabledLoaded = false;
let started = false;

const shown = new Set<string>();

/** Settings writes push_enabled — keep the local publish tray in step. */
export function cacheNotificationPreferences(next: NotificationPreferences): void {
  pushEnabled = next.push;
  pushEnabledLoaded = true;
}

export function clearNotificationPreferencesCache(): void {
  pushEnabled = DEFAULT_NOTIFICATION_PREFERENCES.push;
  pushEnabledLoaded = false;
}

async function ensurePushEnabled(): Promise<boolean> {
  if (pushEnabledLoaded) return pushEnabled;
  const outcome = await fetchNotificationPreferences();
  if (outcome.status === 'ok') {
    cacheNotificationPreferences(outcome.preferences);
  } else {
    pushEnabledLoaded = true;
  }
  return pushEnabled;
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

function onArrival(id: string, message?: { payload?: unknown }): void {
  const alert = notificationAlertFromBroadcast(message ?? null);
  if (!alert || alert.id !== id) return;
  // Same gate as push_announce_notification → notification_wanted(…, 'push').
  if (!alert.pushWanted) return;
  showAlert(alert);
}

/**
 * Start once per session after the notification channel is open.
 * Arrivals without push_wanted (legacy) are ignored for popups;
 * the in-app list still refreshes via subscribeNotificationArrivals.
 */
export function startBrowserNotificationAlerts(): () => void {
  if (started) return () => {};
  started = true;
  void ensurePushEnabled();

  const stop = subscribeNotificationArrivals((id, message) => {
    onArrival(id, message);
  });

  return () => {
    stop();
    started = false;
    shown.clear();
  };
}

/**
 * Settings › push (push_enabled) for PublishTray local OS alerts — same column
 * notification_wanted reads. Not a second preference store.
 */
export function browserPushAllowed(): boolean {
  return pushEnabled;
}

/** Test helpers */
export const __browserNotifTest = {
  reset() {
    started = false;
    pushEnabledLoaded = false;
    pushEnabled = DEFAULT_NOTIFICATION_PREFERENCES.push;
    shown.clear();
  },
  showAlert,
  onArrival,
};
