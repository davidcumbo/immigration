import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('e-mail notification control path', () => {
  it('Settings exposes the e-mail toggle that writes email_enabled', () => {
    const settings = readSource('src/components/settings/NotificationSettings.tsx');
    expect(settings).toContain('notifEmailLabel');
    expect(settings).toContain("patch({ email: next })");
  });

  it('Worker prefs API persists email beside push and muted', () => {
    const worker = readSource('worker/account/notifications.ts');
    expect(worker).toContain('p_email: wanted.email');
    expect(worker).toContain('notification_preferences_set');
  });

  it('dispatch_notification_email gates on notification_wanted email', () => {
    const migration = readSource('supabase/migrations/20261209111000_dispatch_notification_email_wanted.sql');
    expect(migration).toContain("notification_wanted(v_user, v_type, 'email')");
    expect(migration).toContain("email_status = 'skip'");
  });

  it('batch dispatcher also uses notification_wanted email', () => {
    const prefs = readSource('supabase/migrations/20261106100000_notification_preferences.sql');
    expect(prefs).toContain("notification_wanted(v.user_id, v.type, 'email')");
  });
});
