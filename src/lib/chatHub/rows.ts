/**
 * Hub events as the chat pages' Realtime handlers expect their rows. The pages' reducers
 * (appendGroupMessage, onInsert → normalizeIncomingMessage) were written for Realtime's row
 * payloads; an event carries the same facts under the protocol's short names, so one small
 * mapping lets both transports feed the SAME code. Pure.
 */

import type { ChatMessageEvent } from './protocol';

/** The author of an event, or null for an anonymous group message. */
function senderOf(event: ChatMessageEvent): { id: string; name: string | null } | null {
  const from = event.from;
  return 'anon' in from ? null : from;
}

/** A `messages` row for ChatGroupPage.appendGroupMessage. Anonymous events carry no sender. */
export function groupRowFromEvent(event: ChatMessageEvent): Record<string, unknown> {
  const sender = senderOf(event);
  return {
    id: event.id,
    // isUsableRealtimeRow wants a string here; an anonymous bubble is drawn without a name.
    sender_id: sender?.id ?? '',
    text: event.body,
    created_at: event.at,
    type: event.kind,
    media_url: event.media,
    is_anonymous: sender === null,
    reply_to: event.reply,
    topic_id: event.topic,
    sender: sender ? { full_name: sender.name } : null,
    // A truncated body (>2 000 chars) is re-read by id, exactly like a truncated Realtime payload.
    __truncated: event.trunc === true,
  };
}

/** A `direct_messages` / `admin_user_messages` row for MessagesPage's onInsert. */
export function pairRowFromEvent(event: ChatMessageEvent): Record<string, unknown> {
  const base = { id: event.id, sender_id: senderOf(event)?.id ?? null, receiver_id: event.to, is_read: false, created_at: event.at };
  if (event.table === 'admin_user_messages') {
    return { ...base, message: event.body, image_url: event.media, reply_to_id: event.reply };
  }
  return {
    ...base,
    content: event.body,
    business_id: event.biz ?? null,
    accommodation_id: event.acc ?? null,
    story_id: event.story ?? null,
    story_preview_url: event.storyPreview ?? null,
  };
}
