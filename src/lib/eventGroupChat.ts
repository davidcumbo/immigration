/**
 * Event meetup group chat — Worker-mediated, reuses group topics.
 * Browser never talks to PostgREST for ensure/list.
 */

import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type EventGroupChat = {
  groupId: string;
  topicId: string;
  eventId: string;
  name: string;
  path: string;
};

export type EventMyChat = {
  eventId: string;
  title: string;
  groupId: string;
  topicId: string;
  path: string;
  lastMessage: string | null;
  lastMessageAt: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asUuid(value: unknown): string | null {
  return typeof value === 'string' && UUID.test(value) ? value : null;
}

export function normalizeEventGroupChat(body: unknown): EventGroupChat | null {
  const row = asRecord(body);
  if (!row) return null;
  const groupId = asUuid(row.group_id);
  const topicId = asUuid(row.topic_id);
  const eventId = asUuid(row.event_id);
  const name = typeof row.name === 'string' ? row.name.trim().slice(0, 120) : '';
  const path = typeof row.path === 'string' ? row.path.trim().slice(0, 240) : '';
  if (!groupId || !topicId || !eventId || !name || !path.startsWith('/chat-group/')) return null;
  return { groupId, topicId, eventId, name, path };
}

export function normalizeEventMyChats(body: unknown): EventMyChat[] {
  const payload = asRecord(body);
  const items = payload && Array.isArray(payload.items) ? payload.items : [];
  const out: EventMyChat[] = [];
  for (const entry of items) {
    const row = asRecord(entry);
    if (!row) continue;
    const eventId = asUuid(row.event_id);
    const groupId = asUuid(row.group_id);
    const topicId = asUuid(row.topic_id);
    const title = typeof row.title === 'string' ? row.title.trim().slice(0, 120) : '';
    const path = typeof row.path === 'string' ? row.path.trim().slice(0, 240) : '';
    if (!eventId || !groupId || !topicId || !title || !path.startsWith('/chat-group/')) continue;
    out.push({
      eventId,
      title,
      groupId,
      topicId,
      path,
      lastMessage: typeof row.last_message === 'string' ? row.last_message.slice(0, 240) : null,
      lastMessageAt: typeof row.last_message_at === 'string' ? row.last_message_at : null,
    });
  }
  return out;
}

export async function fetchEventGroupChat(eventId: string): Promise<EventGroupChat | null> {
  if (!UUID.test(eventId)) return null;
  const token = await freshAccessToken();
  if (!token) return null;
  try {
    const response = await fetch(platformUrl(`/api/events/${eventId}/group-chat`), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return null;
    return normalizeEventGroupChat(await response.json());
  } catch {
    return null;
  }
}

export async function fetchEventMyChats(): Promise<EventMyChat[]> {
  const token = await freshAccessToken();
  if (!token) return [];
  try {
    const response = await fetch(platformUrl('/api/events/my-chats'), {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return [];
    return normalizeEventMyChats(await response.json());
  } catch {
    return [];
  }
}
