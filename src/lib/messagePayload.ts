/**
 * Builds the insert payload for an outgoing one-to-one message.
 *
 * The two message tables have different shapes, and sending a column one of
 * them does not have is not a soft failure: PostgREST rejects the whole insert
 * with PGRST204, MessagesPage catches it into a console.error, and the message
 * silently never sends.
 *
 * That is exactly the bug this module fixes. `handleSendMessage` built one
 * payload with `reply_to_id` on it and then added the table-specific fields, so
 * replying inside an ordinary direct conversation always failed — the send did
 * nothing, with no error shown and the text left sitting in the box.
 *
 * SCHEMA (verified against production, 2026-08-28):
 *
 *   admin_user_messages   id, sender_id, receiver_id, message, image_url,
 *                         is_read, created_at, reply_to_id
 *   direct_messages       id, sender_id, receiver_id, content, accommodation_id,
 *                         is_read, created_at, business_id
 *
 * Replies and images exist ONLY on admin_user_messages, and that is deliberate,
 * not an oversight to correct: migration 20240326_add_chat_features.sql adds
 * reply_to_id to admin_user_messages alone, with a self-referencing foreign key,
 * and no migration has ever added one to direct_messages. So the fix is to match
 * the payload to the schema, not to widen the schema to match the payload.
 *
 * The column allowlists below are the mechanism: a payload is assembled from
 * intent and then only the keys the target table actually has can survive. A
 * future field added to the wrong branch fails a test here rather than silently
 * breaking sending in production.
 */

export type MessageTable = 'admin_user_messages' | 'direct_messages';

/** Conversation type as MessagesPage models it: 'admin' is the support account. */
export type ConversationType = 'admin' | 'user';

/**
 * Columns each table accepts on insert BY DEFAULT. `id`, `created_at` and
 * `is_read` are omitted deliberately — the database owns them for every
 * ordinary caller. `id` may still be supplied explicitly through
 * `OutgoingMessageIntent.id` (see below), but that is an opt-in override for
 * optimistic-send reconciliation, not a column this module writes to on its
 * own — which is exactly why it stays off this list rather than being added
 * to it.
 *
 * These drive the capability flags below, and are what the tests check every
 * produced payload against. They are not the construction mechanism:
 * buildMessagePayload builds typed literals, so a wrong column fails to
 * compile. This map is the schema statement both the UI and the tests read.
 */
export const MESSAGE_TABLE_COLUMNS: Readonly<Record<MessageTable, readonly string[]>> = Object.freeze({
  admin_user_messages: Object.freeze(['sender_id', 'receiver_id', 'message', 'image_url', 'reply_to_id']),
  direct_messages: Object.freeze(['sender_id', 'receiver_id', 'content', 'business_id', 'accommodation_id']),
});

/** Which table a conversation's messages are written to. */
export function messageTableFor(conversationType: ConversationType | undefined): MessageTable {
  return conversationType === 'admin' ? 'admin_user_messages' : 'direct_messages';
}

/**
 * Whether replies are storable for this conversation.
 *
 * Drives the UI as well as the payload: the reply affordance used to be offered
 * in every conversation, including the ones where sending the reply could only
 * fail. Showing a control that cannot work is worse than not showing it.
 */
export function supportsReplies(table: MessageTable): boolean {
  return MESSAGE_TABLE_COLUMNS[table].includes('reply_to_id');
}

/** Whether image attachments are storable for this conversation. */
export function supportsImages(table: MessageTable): boolean {
  return MESSAGE_TABLE_COLUMNS[table].includes('image_url');
}

export interface OutgoingMessageIntent {
  senderId: string;
  receiverId: string;
  /** Body text. May be empty when the message is an image. */
  text: string;
  imageUrl?: string | null;
  replyToId?: string | null;
  businessId?: string | null;
  /**
   * Client-generated id, used to make an optimistic send reconcile with its own
   * realtime echo (both carry the same id, so appendRealtimeMessage's dedup
   * absorbs the echo as a no-op) and to make a retry after a lost response safe
   * to repeat — a second insert under the same id hits the primary key and comes
   * back as 23505, which the caller treats as success rather than a duplicate.
   * Optional and omitted by default: the database still generates one for every
   * caller that has no optimistic row to reconcile with.
   */
  id?: string;
}

/**
 * Insert shapes, one per table.
 *
 * These are spelled out rather than returning a loose Record so the compiler
 * checks the payload against the generated Supabase types at the call site.
 * That check is worth keeping: it is a second, independent guard against
 * exactly the class of mistake this module exists to fix — a column that does
 * not belong to the target table reaching an insert.
 */
export interface AdminMessageInsert {
  id?: string;
  sender_id: string;
  receiver_id: string;
  message: string;
  image_url?: string;
  reply_to_id?: string;
}

export interface DirectMessageInsert {
  id?: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  business_id?: string;
}

/**
 * Produces the insert payload for `table`.
 *
 * Two guarantees, both asserted in messagePayload.test.ts:
 *   1. Every key in the result is a real column of `table`.
 *   2. Fields the caller did not supply are absent, not present-and-null —
 *      writing an explicit null would overwrite a column rather than leave the
 *      database default in place.
 */
export function buildMessagePayload(
  table: 'admin_user_messages',
  intent: OutgoingMessageIntent
): AdminMessageInsert;
export function buildMessagePayload(
  table: 'direct_messages',
  intent: OutgoingMessageIntent
): DirectMessageInsert;
export function buildMessagePayload(
  table: MessageTable,
  intent: OutgoingMessageIntent
): AdminMessageInsert | DirectMessageInsert;
export function buildMessagePayload(
  table: MessageTable,
  intent: OutgoingMessageIntent
): AdminMessageInsert | DirectMessageInsert {
  // Each branch is annotated with its OWN type, not just returned into the
  // union. That distinction is load-bearing: excess-property checking against a
  // union accepts any property present on any member, so a `reply_to_id` added
  // to the direct branch would compile silently if this returned the union
  // directly — the exact bug this module exists to prevent. Annotating the
  // local narrows the check to one shape, and a stray column fails to build.
  // (Verified by deliberately introducing one.)
  //
  // Optional fields use conditional spreads so an absent value produces no key
  // at all. Sending an explicit null would overwrite the column rather than
  // leave the database default in place.
  if (table === 'admin_user_messages') {
    const adminPayload: AdminMessageInsert = {
      sender_id: intent.senderId,
      receiver_id: intent.receiverId,
      message: intent.text,
      ...(intent.imageUrl ? { image_url: intent.imageUrl } : {}),
      ...(intent.replyToId ? { reply_to_id: intent.replyToId } : {}),
      ...(intent.id ? { id: intent.id } : {}),
    };
    return adminPayload;
  }

  const directPayload: DirectMessageInsert = {
    sender_id: intent.senderId,
    receiver_id: intent.receiverId,
    content: intent.text,
    ...(intent.businessId ? { business_id: intent.businessId } : {}),
    ...(intent.id ? { id: intent.id } : {}),
    // reply_to_id and image_url are intentionally absent: direct_messages has
    // neither column. See the schema note at the top of this file.
  };
  return directPayload;
}
