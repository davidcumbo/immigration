import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('browser push wiring', () => {
  it('starts browser OS alerts from the shell session effect', () => {
    const app = readSource('src/App.tsx');
    expect(app).toContain('startBrowserNotificationAlerts');
    expect(app).toContain('clearNotificationPreferencesCache');
  });

  it('mirrors Settings push_enabled for local publish alerts; platform popups use push_wanted', () => {
    const settings = readSource('src/components/settings/NotificationSettings.tsx');
    expect(settings).toContain('cacheNotificationPreferences');
    expect(settings).toContain('requestNotificationPermission');
    const alerts = readSource('src/lib/browserNotificationAlerts.ts');
    expect(alerts).toContain('alert.pushWanted');
    expect(alerts).not.toContain('notificationCategory');
    const broadcast = readSource('src/lib/notificationBroadcast.ts');
    expect(broadcast).toContain('push_wanted');
    const migration = readSource('supabase/migrations/20261209110000_notification_broadcast_push_wanted.sql');
    expect(migration).toContain("public.notification_wanted(new.user_id, new.type, 'push')");
  });

  it('gates story/short publish OS alerts on push_enabled (same column notification_wanted reads)', () => {
    const tray = readSource('src/components/publish/PublishTray.tsx');
    expect(tray).toContain('browserPushAllowed');
  });

  it('offers the browser Notification permission in Device Permissions (web + phone)', () => {
    const perms = readSource('src/components/settings/DevicePermissions.tsx');
    expect(perms).toContain("name: 'notifications'");
    expect(perms).not.toContain('appOnly');
  });
});
