import { describe, expect, it } from 'vitest';
import { appendInOrder } from './groupChatRealtime';
import { normalizeIncomingMessage } from './messageInbox';
import { appendRealtimeMessage } from './messagePagination';
import {
  directBroadcastTopic,
  groupBroadcastTopic,
  rowFromBroadcast,
  supportBroadcastTopic,
} from './chatBroadcast';

const GROUP_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const GROUP_B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const ME = 'cccccccc-0000-4000-8000-00000000000c';
const OTHER = 'dddddddd-0000-4000-8000-00000000000d';

describe('broadcast topics', () => {
  it('a group topic names that group and no other', () => {
    expect(groupBroadcastTopic(GROUP_A)).toBe(`group:${GROUP_A}`);
    expect(groupBroadcastTopic(GROUP_A)).not.toBe(groupBroadcastTopic(GROUP_B));
  });

  it('a direct or support topic names this account, not the other participant', () => {
    expect(directBroadcastTopic(ME)).toBe(`dm:${ME}`);
    expect(supportBroadcastTopic(ME)).toBe(`support:${ME}`);
    expect(directBroadcastTopic(ME)).not.toContain(OTHER);
    expect(supportBroadcastTopic(OTHER)).not.toContain(ME);
  });

  it('refuses a topic that is not a conversation id', () => {
    expect(() => groupBroadcastTopic('general')).toThrow();
    expect(() => directBroadcastTopic('me')).toThrow();
  });
});

describe('rowFromBroadcast', () => {
  const persisted = {
    id: '11111111-0000-4000-8000-000000000001',
    sender_id: ME,
    text: 'hello',
    created_at: '2026-11-17T10:00:00Z',
    type: 'text',
  };

  it('uses the persisted message id, not the envelope id realtime.send adds', () => {
    const row = rowFromBroadcast({
      payload: { id: 'envelope-not-the-message', record: persisted, operation: 'INSERT' },
    });
    expect(row).toMatchObject({ id: persisted.id, text: 'hello' });
  });

  it('ignores a payload that is not an inserted row', () => {
    expect(rowFromBroadcast(null)).toBeNull();
    expect(rowFromBroadcast({ payload: { id: 'envelope' } })).toBeNull();
    expect(rowFromBroadcast({ payload: { record: { text: 'no id' } } })).toBeNull();
  });

  it('an optimistic row and the broadcast of the same insert are one message', () => {
    const optimistic = {
      id: persisted.id, sender_id: ME, receiver_id: OTHER, created_at: persisted.created_at,
      type: 'direct' as const, message: 'hello',
    };
    const echoed = rowFromBroadcast({ payload: { id: 'envelope', record: { ...persisted, content: 'hello', sender_id: ME, receiver_id: OTHER } } });
    expect(echoed).not.toBeNull();
    const incoming = normalizeIncomingMessage('direct_messages', echoed as Record<string, any>);
    expect(appendRealtimeMessage([optimistic], incoming)).toEqual([optimistic]);
    expect(appendInOrder([persisted], persisted)).toEqual([persisted]);
  });

  it('a message that arrived while the socket was down is appended once the history read returns it', () => {
    const onScreen = [persisted];
    const missed = { ...persisted, id: '22222222-0000-4000-8000-000000000002', created_at: '2026-11-17T10:00:01Z' };
    const caughtUp = [missed].reduce((list, row) => appendInOrder(list, row), onScreen);
    expect(caughtUp.map((row) => row.id)).toEqual([persisted.id, missed.id]);
    expect(appendInOrder(caughtUp, missed)).toBe(caughtUp);
  });
});
