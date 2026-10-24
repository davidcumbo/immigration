import { describe, expect, it } from 'vitest';
import { formatNotificationTime } from './notificationTime';
import { readSource } from '../test/readSource';

describe('formatNotificationTime — the date and the hour, never the hour alone', () => {
  it('shows the day, month, year and time', () => {
    const at = '2026-10-23T05:03:00';
    const expected = new Intl.DateTimeFormat('pt-PT', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    }).format(new Date(at));
    expect(formatNotificationTime(at, 'pt-PT')).toBe(expected);
    expect(expected).toContain('23/10/2026');
    expect(expected).toContain('05:03');
  });

  it('shows nothing for an unreadable timestamp', () => {
    expect(formatNotificationTime('not a date', 'pt-PT')).toBe('');
  });

  it('is what the notifications page prints under each row', () => {
    expect(readSource('src/pages/NotificationsPage.tsx')).toContain('formatNotificationTime(notification.created_at, locale)');
  });
});
