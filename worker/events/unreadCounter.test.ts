import { describe, expect, it } from 'vitest';
import {
  buildUnreadBumpMessage,
  buildUnreadSetMessage,
  isUnreadCounterMessageV1,
} from './unreadCounter';

const USER = '11111111-1111-4111-8111-111111111111';

describe('unread counter queue messages', () => {
  it('builds and validates a bump', () => {
    const message = buildUnreadBumpMessage({
      userId: USER,
      channel: 'messages',
      delta: 1,
      newId: () => '22222222-2222-4222-8222-222222222222',
      now: () => new Date('2026-12-09T12:00:00.000Z'),
    });
    expect(message).toMatchObject({
      v: 1,
      kind: 'unread.bump',
      userId: USER,
      channel: 'messages',
      delta: 1,
    });
    expect(isUnreadCounterMessageV1(message)).toBe(true);
  });

  it('builds and validates a set', () => {
    const message = buildUnreadSetMessage({
      userId: USER,
      channel: 'notifications',
      value: 0,
      newId: () => '33333333-3333-4333-8333-333333333333',
      now: () => new Date('2026-12-09T12:00:00.000Z'),
    });
    expect(isUnreadCounterMessageV1(message)).toBe(true);
    expect(isUnreadCounterMessageV1({ ...message, value: -1 })).toBe(false);
    expect(isUnreadCounterMessageV1({ ...message, kind: 'unread.bump', delta: 0 })).toBe(false);
  });
});
