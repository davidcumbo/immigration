import { describe, expect, it, vi } from 'vitest';
import {
  applyUnreadBumpEvent,
  isUnreadBumpEventBody,
  parseUnreadBumpEvent,
} from './unreadBumpEvents';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

describe('unread bump db-event', () => {
  it('parses a signed insert bump', () => {
    expect(isUnreadBumpEventBody({ kind: 'unread_bump' })).toBe(true);
    expect(parseUnreadBumpEvent({
      v: 1,
      kind: 'unread_bump',
      user_id: USER,
      channel: 'notifications',
      delta: 1,
    })).toEqual({ userId: USER, channel: 'notifications', delta: 1 });
  });

  it('refuses a bad shape', () => {
    expect(parseUnreadBumpEvent({ v: 1, kind: 'unread_bump', user_id: USER, channel: 'notifications', delta: 0 })).toBeNull();
    expect(parseUnreadBumpEvent({ v: 1, kind: 'unread_bump', user_id: 'nope', channel: 'notifications', delta: 1 })).toBeNull();
  });

  it('enqueues onto himmih-unread-counters', async () => {
    const sent: unknown[] = [];
    const outcome = await applyUnreadBumpEvent(
      {
        UNREAD_COUNTER_PIPELINE: 'on',
        UNREAD_COUNTER_QUEUE: { send: vi.fn(async (body: unknown) => { sent.push(body); }) } as never,
      },
      { userId: USER, channel: 'notifications', delta: 1 },
    );
    expect(outcome.queued).toBe(true);
    expect(sent[0]).toMatchObject({ kind: 'unread.bump', channel: 'notifications', delta: 1, userId: USER });
  });
});
