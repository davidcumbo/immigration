import { describe, expect, it } from 'vitest';
import {
  INBOX_PAGE_SIZE,
  inboxFromMessages,
  inboxFromRpcRows,
  inboxUnreadTotal,
  takeInboxPage,
  type InboxEntry,
  type InboxMessageRow,
} from './inboxSummary';

/**
 * The SAME fixture, with the SAME expected answers, as section 3 of
 * supabase/tests/session_chat_reads.sql asserts against `messages_inbox()`. The browser's
 * fallback derivation and the database function must agree; change one, change both.
 */

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const C = 'cccccccc-0000-4000-8000-000000000003';
const X = 'xxxxxxxx-0000-4000-8000-000000000004'; // support
const BZ1 = 'b1b1b1b1-0000-4000-8000-000000000001';
const BZ2 = 'b2b2b2b2-0000-4000-8000-000000000002';

function direct(sender: string, receiver: string, message: string, created_at: string | null, business_id: string | null = null): InboxMessageRow {
  return { sender_id: sender, receiver_id: receiver, message, created_at, business_id };
}
function admin(sender: string, receiver: string, message: string, created_at: string | null): InboxMessageRow {
  return { sender_id: sender, receiver_id: receiver, message, created_at, business_id: null };
}

/** Everything in the database — each account's view of it is what the function sees. */
const DIRECT = [
  // A <-> B: three messages. The OLDEST names BZ1, a later one names BZ2: BZ1 wins.
  { row: direct(A, B, 'first, about BZ1', '2026-01-01T10:00:00Z', BZ1), unread: false },
  { row: direct(B, A, 'second, about BZ2', '2026-01-02T10:00:00Z', BZ2), unread: true },
  { row: direct(B, A, 'third', '2026-01-03T10:00:00Z'), unread: true },
  // A <-> C: A wrote last; C has not read it. That is C's unread, not A's.
  { row: direct(C, A, 'from C, read', '2026-01-04T10:00:00Z'), unread: false },
  { row: direct(A, C, 'A replies to C', '2026-01-05T10:00:00Z'), unread: true },
  // B <-> C: nothing to do with A.
  { row: direct(B, C, 'private B to C', '2026-01-06T10:00:00Z'), unread: true },
  // A row with no timestamp must never be picked as "the latest".
  { row: direct(B, A, 'no timestamp', null), unread: false },
  { row: direct(X, A, 'older, direct table', '2026-01-06T12:00:00Z'), unread: true },
];
const ADMIN = [
  // A <-> X (support): spans BOTH tables; the support-table row is the newest overall.
  { row: admin(A, X, 'help please', '2026-01-07T10:00:00Z'), unread: false },
  { row: admin(X, A, 'support answers', '2026-01-08T10:00:00Z'), unread: true },
];

/** What the fallback reads return for `viewer`: the rows they take part in, and unread senders. */
function readsFor(viewer: string) {
  const mine = [...DIRECT, ...ADMIN].filter(({ row }) => row.sender_id === viewer || row.receiver_id === viewer);
  const messages = mine.map(({ row }) => row);
  const unreadSenders = mine.filter(({ row, unread }) => unread && row.receiver_id === viewer).map(({ row }) => row.sender_id);
  return { messages, unreadSenders };
}

describe('inboxFromMessages (the fallback derivation)', () => {
  it("A: three conversations, newest first, each with the right facts", () => {
    const { messages, unreadSenders } = readsFor(A);
    const inbox = inboxFromMessages(A, messages, unreadSenders);
    expect(inbox.map((entry) => entry.otherId)).toEqual([X, C, B]);
    expect(inbox[0]).toEqual({ otherId: X, lastMessage: 'support answers', lastMessageAt: '2026-01-08T10:00:00Z', businessId: null, unreadCount: 2 });
    expect(inbox[1]).toEqual({ otherId: C, lastMessage: 'A replies to C', lastMessageAt: '2026-01-05T10:00:00Z', businessId: null, unreadCount: 0 });
    expect(inbox[2]).toEqual({ otherId: B, lastMessage: 'third', lastMessageAt: '2026-01-03T10:00:00Z', businessId: BZ1, unreadCount: 2 });
  });

  it("C: C's own two conversations, with C's unread from A", () => {
    const { messages, unreadSenders } = readsFor(C);
    const inbox = inboxFromMessages(C, messages, unreadSenders);
    expect(inbox.map((entry) => entry.otherId)).toEqual([B, A]);
    expect(inbox.find((entry) => entry.otherId === A)?.unreadCount).toBe(1);
  });

  it('an unread message from someone with no conversation on the list is not counted anywhere', () => {
    const inbox = inboxFromMessages(A, [direct(B, A, 'hi', '2026-01-01T00:00:00Z')], [C]);
    expect(inbox).toEqual([{ otherId: B, lastMessage: 'hi', lastMessageAt: '2026-01-01T00:00:00Z', businessId: null, unreadCount: 0 }]);
  });

  it('order does not depend on the order the rows arrive in', () => {
    const { messages, unreadSenders } = readsFor(A);
    const shuffled = [...messages].reverse();
    expect(inboxFromMessages(A, shuffled, unreadSenders)).toEqual(inboxFromMessages(A, messages, unreadSenders));
  });
});

describe('inboxFromRpcRows', () => {
  it('maps the function rows to entries, dropping a row with no counterpart', () => {
    expect(inboxFromRpcRows([
      { other_id: X, last_message: 'support answers', last_message_at: '2026-01-08T10:00:00Z', business_id: null, unread_count: 2 },
      { other_id: B, last_message: 'third', last_message_at: '2026-01-03T10:00:00Z', business_id: BZ1, unread_count: '2' },
      { other_id: null, last_message: 'orphan', last_message_at: null, business_id: null, unread_count: 1 },
    ])).toEqual([
      { otherId: X, lastMessage: 'support answers', lastMessageAt: '2026-01-08T10:00:00Z', businessId: null, unreadCount: 2 },
      { otherId: B, lastMessage: 'third', lastMessageAt: '2026-01-03T10:00:00Z', businessId: BZ1, unreadCount: 2 },
    ]);
  });

  it('a malformed unread count is zero, not NaN', () => {
    expect(inboxFromRpcRows([{ other_id: B, last_message: null, last_message_at: null, business_id: null, unread_count: null }])[0].unreadCount).toBe(0);
  });
});

describe('takeInboxPage', () => {
  const entry = (otherId: string, unreadCount = 0): InboxEntry => ({
    otherId,
    lastMessage: otherId,
    lastMessageAt: '2026-01-01T00:00:00Z',
    businessId: null,
    unreadCount,
  });

  it(`opens only ${INBOX_PAGE_SIZE} contacts and reports the rest for scroll`, () => {
    const entries = Array.from({ length: 25 }, (_, i) => entry(`u${String(i).padStart(2, '0')}`));
    const first = takeInboxPage(entries);
    expect(first.page).toHaveLength(INBOX_PAGE_SIZE);
    expect(first.remaining).toHaveLength(15);
    const second = takeInboxPage(first.remaining);
    expect(second.page).toHaveLength(INBOX_PAGE_SIZE);
    expect(second.page[0].otherId).toBe('u10');
    expect(second.remaining).toHaveLength(5);
  });

  it('forces must-include contacts into the first page even when they sort later', () => {
    const entries = Array.from({ length: 15 }, (_, i) => entry(`u${String(i).padStart(2, '0')}`));
    const first = takeInboxPage(entries, { mustIncludeIds: ['u14'] });
    expect(first.page.some((row) => row.otherId === 'u14')).toBe(true);
    expect(first.page.length).toBeLessThanOrEqual(INBOX_PAGE_SIZE);
    expect(first.remaining.some((row) => row.otherId === 'u14')).toBe(false);
    expect(first.remaining.length).toBe(15 - first.page.length);
  });

  it('unread total is independent of how many rows are hydrated', () => {
    expect(inboxUnreadTotal([entry('a', 2), entry('b', 0), entry('c', 5)])).toBe(7);
  });
});

describe('what the messages page hydrates', () => {
  it('pages the inbox through takeInboxPage instead of resolving every contact on open', async () => {
    const { readSource } = await import('../test/readSource');
    const page = readSource('src/pages/MessagesPage.tsx');
    expect(page).toContain('takeInboxPage(');
    expect(page).toContain('INBOX_PAGE_SIZE');
    expect(page).toContain('pendingInboxRef');
  });
});
