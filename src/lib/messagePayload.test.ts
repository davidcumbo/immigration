import { describe, expect, it } from 'vitest';
import {
  MESSAGE_TABLE_COLUMNS,
  buildMessagePayload,
  messageTableFor,
  supportsImages,
  supportsReplies,
  type MessageTable,
} from './messagePayload';

/**
 * Regression tests for the silent send failure.
 *
 * The bug: one payload was built with `reply_to_id` on it regardless of target
 * table, so replying in an ordinary direct conversation sent a column
 * direct_messages does not have. PostgREST rejected the insert, the page caught
 * it into a console.error, and the message silently never sent.
 *
 * The column lists below are transcribed from the production schema, verified
 * 2026-08-28. If a migration changes either table, these tests should be
 * updated in the same commit.
 */

const PRODUCTION_COLUMNS: Record<MessageTable, string[]> = {
  admin_user_messages: [
    'id', 'sender_id', 'receiver_id', 'message', 'image_url',
    'is_read', 'created_at', 'reply_to_id',
  ],
  direct_messages: [
    'id', 'sender_id', 'receiver_id', 'content', 'accommodation_id',
    'is_read', 'created_at', 'business_id',
  ],
};

const SENDER = '11111111-1111-4111-8111-111111111111';
const RECEIVER = '22222222-2222-4222-8222-222222222222';
const REPLY_TO = '33333333-3333-4333-8333-333333333333';

describe('table selection', () => {
  it('routes the support conversation to admin_user_messages', () => {
    expect(messageTableFor('admin')).toBe('admin_user_messages');
  });

  it('routes every other conversation to direct_messages', () => {
    expect(messageTableFor('user')).toBe('direct_messages');
    expect(messageTableFor(undefined)).toBe('direct_messages');
  });
});

describe('capability flags follow the schema', () => {
  it('allows replies only where the column exists', () => {
    expect(supportsReplies('admin_user_messages')).toBe(true);
    expect(supportsReplies('direct_messages')).toBe(false);
  });

  it('allows images only where the column exists', () => {
    expect(supportsImages('admin_user_messages')).toBe(true);
    expect(supportsImages('direct_messages')).toBe(false);
  });
});

describe('the allowlists match the production schema', () => {
  it('names only columns that actually exist on each table', () => {
    for (const table of Object.keys(MESSAGE_TABLE_COLUMNS) as MessageTable[]) {
      for (const column of MESSAGE_TABLE_COLUMNS[table]) {
        expect(PRODUCTION_COLUMNS[table], `${table}.${column}`).toContain(column);
      }
    }
  });

  it('does not offer database-owned columns for insert', () => {
    for (const table of Object.keys(MESSAGE_TABLE_COLUMNS) as MessageTable[]) {
      for (const owned of ['id', 'created_at', 'is_read']) {
        expect(MESSAGE_TABLE_COLUMNS[table]).not.toContain(owned);
      }
    }
  });
});

describe('direct_messages payload — the regression', () => {
  it('NEVER carries reply_to_id, even when a reply is in progress', () => {
    const payload = buildMessagePayload('direct_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: 'replying to you',
      replyToId: REPLY_TO,
    });
    expect(payload).not.toHaveProperty('reply_to_id');
  });

  it('still sends the message body when a reply was in progress', () => {
    // The old code did not just drop the reply — the whole insert failed, so
    // nothing sent at all. The message itself must survive.
    const payload = buildMessagePayload('direct_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: 'replying to you',
      replyToId: REPLY_TO,
    });
    expect(payload).toEqual({
      sender_id: SENDER,
      receiver_id: RECEIVER,
      content: 'replying to you',
    });
  });

  it('never carries image_url, which direct_messages also lacks', () => {
    const payload = buildMessagePayload('direct_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: '',
      imageUrl: 'https://immitrip.com/media/x.jpg',
    });
    expect(payload).not.toHaveProperty('image_url');
  });

  it('includes business_id when the conversation has one', () => {
    const payload = buildMessagePayload('direct_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: 'hello',
      businessId: 'biz-1',
    });
    expect(payload.business_id).toBe('biz-1');
  });

  it('omits business_id entirely when there is none', () => {
    // Absent, not null: an explicit null would overwrite the column.
    const payload = buildMessagePayload('direct_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: 'hello',
      businessId: null,
    });
    expect(payload).not.toHaveProperty('business_id');
  });
});

describe('admin_user_messages payload — replies must keep working', () => {
  it('carries reply_to_id when replying', () => {
    const payload = buildMessagePayload('admin_user_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: 'answering',
      replyToId: REPLY_TO,
    });
    expect(payload.reply_to_id).toBe(REPLY_TO);
    expect(payload.message).toBe('answering');
  });

  it('omits reply_to_id for an ordinary message', () => {
    const payload = buildMessagePayload('admin_user_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: 'just a message',
    });
    expect(payload).not.toHaveProperty('reply_to_id');
  });

  it('carries image_url for an image message', () => {
    const payload = buildMessagePayload('admin_user_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: '',
      imageUrl: 'https://immitrip.com/media/x.jpg',
    });
    expect(payload.image_url).toBe('https://immitrip.com/media/x.jpg');
    // An image-only message keeps its empty body, as before.
    expect(payload.message).toBe('');
  });

  it('never carries direct-message-only columns', () => {
    const payload = buildMessagePayload('admin_user_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: 'hello',
      businessId: 'biz-1',
    });
    expect(payload).not.toHaveProperty('business_id');
    expect(payload).not.toHaveProperty('content');
  });
});

describe('client-supplied id — optimistic send reconciliation', () => {
  it('omits id when the caller does not supply one', () => {
    const payload = buildMessagePayload('direct_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: 'hello',
    });
    expect(payload).not.toHaveProperty('id');
  });

  it('carries the id through for direct_messages when supplied', () => {
    const tempId = '44444444-4444-4444-8444-444444444444';
    const payload = buildMessagePayload('direct_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: 'hello',
      id: tempId,
    });
    expect(payload.id).toBe(tempId);
  });

  it('carries the id through for admin_user_messages when supplied', () => {
    const tempId = '55555555-5555-4555-8555-555555555555';
    const payload = buildMessagePayload('admin_user_messages', {
      senderId: SENDER,
      receiverId: RECEIVER,
      text: 'hello',
      id: tempId,
    });
    expect(payload.id).toBe(tempId);
  });
});

describe('every produced payload is schema-valid', () => {
  const intents = [
    { name: 'plain', intent: { senderId: SENDER, receiverId: RECEIVER, text: 'hi' } },
    { name: 'reply', intent: { senderId: SENDER, receiverId: RECEIVER, text: 'hi', replyToId: REPLY_TO } },
    { name: 'image', intent: { senderId: SENDER, receiverId: RECEIVER, text: '', imageUrl: 'u' } },
    { name: 'business', intent: { senderId: SENDER, receiverId: RECEIVER, text: 'hi', businessId: 'b' } },
    {
      name: 'everything at once',
      intent: {
        senderId: SENDER, receiverId: RECEIVER, text: 'hi',
        replyToId: REPLY_TO, imageUrl: 'u', businessId: 'b',
      },
    },
  ];

  for (const table of ['admin_user_messages', 'direct_messages'] as MessageTable[]) {
    for (const { name, intent } of intents) {
      it(`${table} / ${name} produces only real columns`, () => {
        const payload = buildMessagePayload(table, intent);
        for (const column of Object.keys(payload)) {
          expect(PRODUCTION_COLUMNS[table], `${table} rejects "${column}"`).toContain(column);
        }
        // Sender and receiver are always required for the row to be routable.
        expect(payload.sender_id).toBe(SENDER);
        expect(payload.receiver_id).toBe(RECEIVER);
      });
    }
  }
});
