import { describe, expect, it } from 'vitest';
import {
  applyIncomingToConversations,
  applyReadReceiptToMessages,
  counterpartOf,
  inboxBroadcastTopics,
  markConversationRead,
  normalizeIncomingMessage,
  reconcileThread,
} from './messageInbox';

const ME = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const C = 'cccccccc-0000-4000-8000-000000000003';
const SUPPORT = 'dddddddd-0000-4000-8000-000000000004';

describe('inboxBroadcastTopics', () => {
  it('is this account\'s direct topic and its support topic, and nobody else\'s', () => {
    const topics = inboxBroadcastTopics(ME);
    expect(topics).toEqual([
      { table: 'direct_messages', topic: `dm:${ME}` },
      { table: 'admin_user_messages', topic: `support:${ME}` },
    ]);
    expect(topics.some((topic) => topic.topic.includes(B))).toBe(false);
  });
});

describe('normalizeIncomingMessage', () => {
  it('tags the source and gives the text one name, as the fetch path does', () => {
    expect(normalizeIncomingMessage('direct_messages', { id: 'm1', sender_id: B, receiver_id: ME, content: 'hi', created_at: 't' }))
      .toMatchObject({ id: 'm1', type: 'direct', message: 'hi' });
    expect(normalizeIncomingMessage('admin_user_messages', { id: 'm2', sender_id: SUPPORT, receiver_id: ME, message: 'hello', created_at: 't' }))
      .toMatchObject({ id: 'm2', type: 'admin', message: 'hello' });
  });

  it('counterpartOf is the other side of the viewer', () => {
    expect(counterpartOf({ sender_id: B, receiver_id: ME }, ME)).toBe(B);
    expect(counterpartOf({ sender_id: ME, receiver_id: C }, ME)).toBe(C);
  });
});

describe('applyIncomingToConversations', () => {
  const list = [
    { id: SUPPORT, isPinned: true, lastMessage: 'old support', lastMessageTime: '2026-01-01T00:00:00Z', unreadCount: 0 },
    { id: B, lastMessage: 'from B', lastMessageTime: '2026-01-03T00:00:00Z', unreadCount: 0 },
    { id: C, lastMessage: 'from C', lastMessageTime: '2026-01-02T00:00:00Z', unreadCount: 1 },
  ];
  const incoming = (sender: string, receiver: string, at: string) =>
    normalizeIncomingMessage('direct_messages', { id: `m-${at}`, sender_id: sender, receiver_id: receiver, content: 'new', created_at: at });

  it('a message to the viewer in a thread that is not open: unread +1, row to the top (below the pinned support row)', () => {
    const { conversations, known } = applyIncomingToConversations(list, incoming(C, ME, '2026-01-04T00:00:00Z'), { viewerId: ME, openConversationId: B });
    expect(known).toBe(true);
    expect(conversations.map((c) => c.id)).toEqual([SUPPORT, C, B]);
    expect(conversations[1]).toMatchObject({ lastMessage: 'new', lastMessageTime: '2026-01-04T00:00:00Z', unreadCount: 2 });
  });

  it('a message to the viewer in the thread that IS open is not unread', () => {
    const { conversations } = applyIncomingToConversations(list, incoming(B, ME, '2026-01-04T00:00:00Z'), { viewerId: ME, openConversationId: B });
    expect(conversations.find((c) => c.id === B)).toMatchObject({ unreadCount: 0, lastMessage: 'new' });
  });

  it("the viewer's own message (another device) moves the row and is never unread", () => {
    const { conversations } = applyIncomingToConversations(list, incoming(ME, C, '2026-01-04T00:00:00Z'), { viewerId: ME, openConversationId: null });
    expect(conversations.map((c) => c.id)).toEqual([SUPPORT, C, B]);
    expect(conversations[1].unreadCount).toBe(1);
  });

  it('a duplicate delivery (same or older timestamp) changes nothing', () => {
    const { conversations } = applyIncomingToConversations(list, incoming(B, ME, '2026-01-03T00:00:00Z'), { viewerId: ME, openConversationId: null });
    expect(conversations).toBe(list);
  });

  it('a message from someone not on the list is reported as unknown and leaves the list untouched', () => {
    const stranger = 'eeeeeeee-0000-4000-8000-000000000005';
    const { conversations, known } = applyIncomingToConversations(list, incoming(stranger, ME, '2026-01-04T00:00:00Z'), { viewerId: ME, openConversationId: null });
    expect(known).toBe(false);
    expect(conversations).toBe(list);
  });

  it('never mutates the list it was given', () => {
    const before = JSON.stringify(list);
    applyIncomingToConversations(list, incoming(C, ME, '2026-01-04T00:00:00Z'), { viewerId: ME, openConversationId: null });
    expect(JSON.stringify(list)).toBe(before);
  });
});

describe('markConversationRead', () => {
  it('clears the count and returns the same array when there was nothing to clear', () => {
    const list = [{ id: B, unreadCount: 3 }, { id: C, unreadCount: 0 }];
    expect(markConversationRead(list, B)[0].unreadCount).toBe(0);
    expect(markConversationRead(list, C)).toBe(list);
    expect(markConversationRead(list, 'nobody')).toBe(list);
  });
});

describe('applyReadReceiptToMessages', () => {
  const thread = [
    { id: 'm1', sender_id: ME, receiver_id: B, is_read: false },
    { id: 'm2', sender_id: B, receiver_id: ME, is_read: true },
  ];

  it('marks the viewer\'s own row as visualized and returns the same array otherwise', () => {
    const next = applyReadReceiptToMessages(thread, { id: 'm1', sender_id: ME, is_read: true }, ME);
    expect(next[0].is_read).toBe(true);
    expect(next).not.toBe(thread);
    expect(applyReadReceiptToMessages(thread, { id: 'm2', sender_id: B, is_read: true }, ME)).toBe(thread);
    expect(applyReadReceiptToMessages(thread, { id: 'm1', sender_id: ME, is_read: false }, ME)).toBe(thread);
  });
});

describe('reconcileThread', () => {
  type Row = { id: string; created_at: string; type: 'direct'; message: string; pending?: boolean; failed?: boolean };
  const row = (id: string, created_at: string, extra: Partial<Row> = {}): Row => ({ id, created_at, type: 'direct', message: id, ...extra });

  it('the server page replaces what it covers', () => {
    const existing = [row('a', '2026-01-01T00:00:01Z', { message: 'stale' }), row('b', '2026-01-01T00:00:02Z')];
    const fetched = [row('a', '2026-01-01T00:00:01Z', { message: 'fresh' }), row('b', '2026-01-01T00:00:02Z')];
    const { messages, keptOlderHistory } = reconcileThread(existing, fetched, false);
    expect(messages).toEqual(fetched);
    expect(keptOlderHistory).toBe(false);
  });

  it('keeps a message still being sent, and one whose send failed', () => {
    const existing = [row('a', '2026-01-01T00:00:01Z'), row('tmp', '2026-01-01T00:00:03Z', { pending: true }), row('bad', '2026-01-01T00:00:00Z', { failed: true })];
    const fetched = [row('a', '2026-01-01T00:00:01Z'), row('b', '2026-01-01T00:00:02Z')];
    const { messages } = reconcileThread(existing, fetched, false);
    expect(messages.map((m) => m.id)).toEqual(['bad', 'a', 'b', 'tmp']);
  });

  it('keeps a message that arrived over Realtime after the page was read', () => {
    const existing = [row('a', '2026-01-01T00:00:01Z'), row('live', '2026-01-01T00:00:09Z')];
    const fetched = [row('a', '2026-01-01T00:00:01Z'), row('b', '2026-01-01T00:00:02Z')];
    expect(reconcileThread(existing, fetched, false).messages.map((m) => m.id)).toEqual(['a', 'b', 'live']);
  });

  it('keeps older pages the reader scrolled back through, as long as the server confirms older history', () => {
    const existing = [row('old1', '2025-12-31T00:00:00Z'), row('old2', '2025-12-31T00:00:01Z'), row('a', '2026-01-01T00:00:01Z')];
    const fetched = [row('a', '2026-01-01T00:00:01Z'), row('b', '2026-01-01T00:00:02Z')];
    const kept = reconcileThread(existing, fetched, true);
    expect(kept.messages.map((m) => m.id)).toEqual(['old1', 'old2', 'a', 'b']);
    expect(kept.keptOlderHistory).toBe(true);
    // No older history on the server: those rows were deleted, and they go.
    const dropped = reconcileThread(existing, fetched, false);
    expect(dropped.messages.map((m) => m.id)).toEqual(['a', 'b']);
    expect(dropped.keptOlderHistory).toBe(false);
  });

  it('drops a row inside the page range that the server no longer has (deleted)', () => {
    // Same timestamp spelling throughout: the order is the string order messagePagination
    // uses for its cursor, which is only meaningful when every row is spelled alike.
    const existing = [row('a', '2026-01-01T00:00:01.000Z'), row('gone', '2026-01-01T00:00:01.500Z'), row('b', '2026-01-01T00:00:02.000Z')];
    const fetched = [row('a', '2026-01-01T00:00:01.000Z'), row('b', '2026-01-01T00:00:02.000Z')];
    expect(reconcileThread(existing, fetched, true).messages.map((m) => m.id)).toEqual(['a', 'b']);
  });

  it('an empty page empties the thread, except what is still unsent', () => {
    const existing = [row('a', '2026-01-01T00:00:01Z'), row('tmp', '2026-01-01T00:00:03Z', { pending: true })];
    expect(reconcileThread(existing, [], false).messages.map((m) => m.id)).toEqual(['tmp']);
  });
});
