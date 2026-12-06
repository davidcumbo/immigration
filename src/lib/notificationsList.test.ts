import { describe, expect, it } from 'vitest';
import {
  NOTIFICATION_COLUMNS,
  appendNotificationPage,
  mergeNotificationHead,
  nextNotificationCursor,
  olderThanFilter,
  unreadIdsInPage,
  type NotificationItem,
} from './notificationsList';
import { readSource } from '../test/readSource';

const row = (id: string, createdAt: string, extra: Partial<NotificationItem> = {}): NotificationItem => ({
  id,
  title: null,
  content: id,
  type: 'info',
  created_at: createdAt,
  is_read: false,
  link_path: null,
  ...extra,
});

const ids = (items: NotificationItem[]) => items.map((item) => item.id);

describe('the cursor', () => {
  it('starts after the last row listed, with the server\'s own timestamp string', () => {
    const items = [row('b', '2026-10-06T10:00:00.123456+00:00'), row('a', '2026-10-06T09:00:00+00:00')];
    expect(nextNotificationCursor(items)).toEqual({ createdAt: '2026-10-06T09:00:00+00:00', id: 'a' });
    expect(nextNotificationCursor([])).toBeNull();
  });

  it('asks for rows strictly older, breaking created_at ties by id like the index does', () => {
    expect(olderThanFilter({ createdAt: '2026-10-06T09:00:00+00:00', id: 'a' }))
      .toBe('created_at.lt.2026-10-06T09:00:00+00:00,and(created_at.eq.2026-10-06T09:00:00+00:00,id.lt.a)');
  });
});

describe('appending an older page', () => {
  it('adds what is new at the end and never lists a row twice', () => {
    const current = [row('c', '2026-10-06T12:00:00Z'), row('b', '2026-10-06T11:00:00Z')];
    const page = [row('b', '2026-10-06T11:00:00Z'), row('a', '2026-10-06T10:00:00Z')];
    expect(ids(appendNotificationPage(current, page))).toEqual(['c', 'b', 'a']);
  });
});

describe('reading the newest page again', () => {
  const PAGE = 3;

  it('puts what arrived on top and keeps the older rows below', () => {
    const current = [row('c', '2026-10-06T12:00:00Z'), row('b', '2026-10-06T11:00:00Z'), row('a', '2026-10-06T10:00:00Z'), row('z', '2026-10-05T10:00:00Z')];
    const head = [row('e', '2026-10-06T14:00:00Z'), row('d', '2026-10-06T13:00:00Z'), row('c', '2026-10-06T12:00:00Z')];
    expect(ids(mergeNotificationHead(current, head, PAGE))).toEqual(['e', 'd', 'c', 'b', 'a', 'z']);
  });

  it('takes the head\'s copy of a row it already listed (read state changed elsewhere)', () => {
    const current = [row('c', '2026-10-06T12:00:00Z'), row('b', '2026-10-06T11:00:00Z'), row('a', '2026-10-06T10:00:00Z')];
    const head = [row('c', '2026-10-06T12:00:00Z', { is_read: true }), row('b', '2026-10-06T11:00:00Z'), row('a', '2026-10-06T10:00:00Z')];
    expect(mergeNotificationHead(current, head, PAGE)[0].is_read).toBe(true);
  });

  it('drops a row deleted on another device: within the head\'s range, but not in the head', () => {
    const current = [row('c', '2026-10-06T12:00:00Z'), row('gone', '2026-10-06T11:30:00Z'), row('b', '2026-10-06T11:00:00Z'), row('a', '2026-10-06T10:00:00Z')];
    const head = [row('c', '2026-10-06T12:00:00Z'), row('b', '2026-10-06T11:00:00Z'), row('a', '2026-10-06T10:00:00Z')];
    expect(ids(mergeNotificationHead(current, head, PAGE))).toEqual(['c', 'b', 'a']);
  });

  it('a head shorter than a page is the whole list', () => {
    const current = [row('b', '2026-10-06T11:00:00Z'), row('a', '2026-10-06T10:00:00Z')];
    expect(ids(mergeNotificationHead(current, [row('b', '2026-10-06T11:00:00Z')], PAGE))).toEqual(['b']);
  });

  it('compares instants, not strings: the same instant spelt two ways is not "older"', () => {
    // 'x' sits at the head's oldest instant, spelt differently, and before 'b' in id order — so
    // it is inside the head's range, and absent from it: deleted. As strings, "…00.100+00:00"
    // sorts below "…00.1Z" and 'x' would have been kept as if it were older.
    const current = [
      row('c', '2026-10-06T12:00:00Z'),
      row('x', '2026-10-06T11:00:00.100+00:00'),
      row('b', '2026-10-06T11:00:00.100+00:00'),
      row('a', '2026-10-06T10:00:00Z'),
    ];
    const head = [row('d', '2026-10-06T13:00:00Z'), row('c', '2026-10-06T12:00:00Z'), row('b', '2026-10-06T11:00:00.1Z')];
    expect(ids(mergeNotificationHead(current, head, PAGE))).toEqual(['d', 'c', 'b', 'a']);
  });
});

describe('unread ids in a loaded page', () => {
  it('returns only unread ids so mark-read never scans the whole account', () => {
    expect(unreadIdsInPage([
      row('a', '2026-10-06T12:00:00Z', { is_read: true }),
      row('b', '2026-10-06T11:00:00Z', { is_read: false }),
      row('c', '2026-10-06T10:00:00Z'),
    ])).toEqual(['b', 'c']);
  });
});

describe('what the page reads', () => {
  const PAGE_SOURCE = readSource('src/pages/NotificationsPage.tsx');

  it('reads a page at a time, never the whole history', () => {
    expect(PAGE_SOURCE).toContain('.limit(NOTIFICATIONS_PAGE_SIZE)');
    expect(PAGE_SOURCE).not.toMatch(/from\('notifications'\)\.select\('\*'\)/);
  });

  it('reads only the columns a row draws (activity fields when live)', () => {
    expect(PAGE_SOURCE).toContain('NOTIFICATION_COLUMNS_ACTIVITY');
    expect(PAGE_SOURCE).toContain('NOTIFICATION_COLUMNS_BASE');
    expect(NOTIFICATION_COLUMNS).toContain('actor_avatar');
    expect(NOTIFICATION_COLUMNS).not.toContain('email');
  });

  it('when something arrives, reads the newest page again rather than everything', () => {
    expect(PAGE_SOURCE).toContain('mergeNotificationHead(');
  });

  it('marks only the loaded page unread ids, never every unread for the account', () => {
    expect(PAGE_SOURCE).toContain('unreadIdsInPage');
    expect(PAGE_SOURCE).toContain(".in('id', ids)");
    expect(PAGE_SOURCE).not.toMatch(/\.eq\('is_read',\s*false\)/);
  });
});
