import { describe, expect, it } from 'vitest';
import {
  notificationAlertFromBroadcast,
  notificationBroadcastTopic,
  notificationIdFromBroadcast,
} from './notificationBroadcast';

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

  it('keeps the persisted id from the payload', () => {
    expect(notificationIdFromBroadcast({
      payload: { id: NOTE, title: 'secret', content: 'secret', email_params: { to: 'a@b.c' } },
    })).toBe(NOTE);
    expect(notificationIdFromBroadcast({ payload: { title: 'no id' } })).toBeNull();
    expect(notificationIdFromBroadcast(null)).toBeNull();
  });

  it('exposes display fields for browser alerts and never requires email_params', () => {
    expect(notificationAlertFromBroadcast({
      payload: {
        id: NOTE,
        type: 'post_like',
        title: '  Novo gosto  ',
        content: 'Alguém gostou',
        link_path: '/notifications',
        email_params: { to: 'a@b.c' },
      },
    })).toEqual({
      id: NOTE,
      type: 'post_like',
      title: 'Novo gosto',
      content: 'Alguém gostou',
      linkPath: '/notifications',
    });
    expect(notificationAlertFromBroadcast({
      payload: { id: NOTE, link_path: 'https://evil.example' },
    })?.linkPath).toBeNull();
  });
});
