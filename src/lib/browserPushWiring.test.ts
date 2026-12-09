import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('browser push wiring', () => {
  it('starts browser OS alerts from the shell session effect', () => {
    const app = readSource('src/App.tsx');
    expect(app).toContain('startBrowserNotificationAlerts');
    expect(app).toContain('clearNotificationPreferencesCache');
  });

  it('caches prefs when Settings saves so the toggle is respected live', () => {
    const settings = readSource('src/components/settings/NotificationSettings.tsx');
    expect(settings).toContain('cacheNotificationPreferences');
    // Enabling push on web asks for Notification.permission so browser alerts can show.
    expect(settings).toContain('requestNotificationPermission');
  });

  it('gates story/short publish OS alerts on the same push preference', () => {
    const tray = readSource('src/components/publish/PublishTray.tsx');
    expect(tray).toContain('browserPushAllowed');
  });

  it('offers the browser Notification permission in Device Permissions (web + phone)', () => {
    const perms = readSource('src/components/settings/DevicePermissions.tsx');
    expect(perms).toContain("name: 'notifications'");
    expect(perms).not.toContain('appOnly');
  });
});
