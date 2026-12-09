import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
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

  it('exposes display fields + push_wanted for browser alerts and never requires email_params', () => {
    expect(notificationAlertFromBroadcast({
      payload: {
        id: NOTE,
        type: 'post_like',
        title: '  Novo gosto  ',
        content: 'Alguém gostou',
        link_path: '/notifications',
        push_wanted: true,
        email_params: { to: 'a@b.c' },
      },
    })).toEqual({
      id: NOTE,
      type: 'post_like',
      title: 'Novo gosto',
      content: 'Alguém gostou',
      linkPath: '/notifications',
      pushWanted: true,
    });
    expect(notificationAlertFromBroadcast({
      payload: { id: NOTE, push_wanted: false, link_path: 'https://evil.example' },
    })).toEqual({
      id: NOTE,
      type: '',
      title: '',
      content: '',
      linkPath: null,
      pushWanted: false,
    });
    // Without push_wanted there is no alert payload — client must not invent a prefs gate.
    expect(notificationAlertFromBroadcast({
      payload: { id: NOTE, title: 'Like', push_wanted: 'yes' },
    })).toBeNull();
    expect(notificationAlertFromBroadcast({
      payload: { id: NOTE, title: 'Like' },
    })).toBeNull();
  });

  it('lights the bell on Broadcast and refreshes the edge counter on subscribe', () => {
    const source = readSource('src/lib/notificationBroadcast.ts');
    expect(source).toMatch(/patchUnreadCounts\(\{\s*notifications:/);
    expect(source).toMatch(/refreshUnreadCounts\(\{\s*force:\s*true\s*\}\)/);
    expect(source).toMatch(/status === 'SUBSCRIBED'/);
    expect(source).toMatch(/scheduleUnreadEdgeSync/);
  });
});
