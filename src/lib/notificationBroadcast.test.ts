import { describe, expect, it } from 'vitest';
import { notificationBroadcastTopic, notificationIdFromBroadcast } from './notificationBroadcast';

const ME = 'aaaaaaaa-0000-4000-8000-00000000000a';
const OTHER = 'bbbbbbbb-0000-4000-8000-00000000000b';
const NOTE = 'cccccccc-0000-4000-8000-00000000000c';

describe('notification broadcast', () => {
  it('names only this account', () => {
    expect(notificationBroadcastTopic(ME)).toBe(`user:${ME}:notifications`);
    expect(notificationBroadcastTopic(ME)).not.toContain(OTHER);
  });

  it('refuses a topic that is not an account id', () => {
    expect(() => notificationBroadcastTopic('me')).toThrow();
  });

  it('keeps the persisted id and drops anything else in the payload', () => {
    expect(notificationIdFromBroadcast({
      payload: { id: NOTE, title: 'secret', content: 'secret', email_params: { to: 'a@b.c' } },
    })).toBe(NOTE);
    expect(notificationIdFromBroadcast({ payload: { title: 'no id' } })).toBeNull();
    expect(notificationIdFromBroadcast(null)).toBeNull();
  });
});
