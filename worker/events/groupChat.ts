/**
 * Event meetup group chat — reuses community_groups + group_topics.
 * GET /api/events/:eventId/group-chat — ensure + join for confirmed participants.
 * GET /api/events/my-chats — inbox rows for the viewer's event topics only.
 */

import { callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';

export const EVENT_GROUP_CHAT_ROUTE_PREFIX = '/api/events/';
export const EVENT_MY_CHATS_ROUTE = '/api/events/my-chats';
export const EVENT_ENSURE_CHAT_RPC = 'event_ensure_group_chat';
export const EVENT_MY_CHATS_RPC = 'event_my_chats';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type EventChatJson = (body: unknown, status?: number, headers?: Record<string, string>) => Response;

export type EventChatDeps = {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string | null) => Promise<string | null>;
  allowRateLimit: (
    userId: string,
    kind: string,
    windowSeconds: number,
    max: number,
  ) => Promise<boolean>;
  callUserRpc: (
    fn: string,
    args: Record<string, unknown>,
    token: string,
  ) => Promise<{ ok: boolean; status: number; data: unknown }>;
  json: EventChatJson;
};

export type EventGroupChatPayload = {
  group_id: string;
  topic_id: string;
  event_id: string;
  name: string;
  path: string;
};

export type EventMyChatItem = {
  event_id: string;
  title: string;
  group_id: string;
  topic_id: string;
  path: string;
  last_message: string | null;
  last_message_at: string | null;
};

function off() {
  return { error: 'Event group chat is not available yet.', code: 'EVENT_CHAT_OFF' };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asUuid(value: unknown): string | null {
  return typeof value === 'string' && UUID_RE.test(value) ? value : null;
}

function asText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

export function parseEventIdFromPath(pathname: string): string | null {
  const match = /^\/api\/events\/([0-9a-f-]{36})\/group-chat\/?$/i.exec(pathname);
  return match && UUID_RE.test(match[1]) ? match[1] : null;
}

export function normalizeEventGroupChat(data: unknown): EventGroupChatPayload | null {
  const row = asRecord(data);
  if (!row) return null;
  const groupId = asUuid(row.group_id);
  const topicId = asUuid(row.topic_id);
  const eventId = asUuid(row.event_id);
  const name = asText(row.name, 120);
  const path = asText(row.path, 240);
  if (!groupId || !topicId || !eventId || !name || !path) return null;
  if (!path.startsWith('/chat-group/')) return null;
  return {
    group_id: groupId,
    topic_id: topicId,
    event_id: eventId,
    name,
    path,
  };
}

export function normalizeEventMyChats(data: unknown): EventMyChatItem[] {
  const payload = asRecord(data);
  const items = payload && Array.isArray(payload.items) ? payload.items : [];
  const out: EventMyChatItem[] = [];
  for (const entry of items) {
    const row = asRecord(entry);
    if (!row) continue;
    const eventId = asUuid(row.event_id);
    const groupId = asUuid(row.group_id);
    const topicId = asUuid(row.topic_id);
    const title = asText(row.title, 120);
    const path = asText(row.path, 240);
    if (!eventId || !groupId || !topicId || !title || !path) continue;
    if (!path.startsWith('/chat-group/')) continue;
    out.push({
      event_id: eventId,
      title,
      group_id: groupId,
      topic_id: topicId,
      path,
      last_message: asText(row.last_message, 240),
      last_message_at: typeof row.last_message_at === 'string' ? row.last_message_at : null,
    });
  }
  return out;
}

export async function handleEventGroupChat(
  request: Request,
  eventId: string,
  deps: EventChatDeps,
): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json({ error: 'Invalid or expired session.' }, 401);

  if (!(await deps.allowRateLimit(userId, 'event-group-chat', 60, 30))) {
    return deps.json({ error: 'Too many requests. Please slow down.' }, 429, { 'Retry-After': '60' });
  }

  try {
    const result = await deps.callUserRpc(EVENT_ENSURE_CHAT_RPC, { p_event_id: eventId }, token);
    if (!result.ok) {
      if (result.status === 404) return deps.json(off(), 404);
      const err = asRecord(result.data);
      const code = typeof err?.code === 'string' ? err.code : '';
      if (code === '42501' || result.status === 403) {
        return deps.json({ error: 'Not a confirmed participant.', code: 'FORBIDDEN' }, 403);
      }
      if (code === 'P0002' || result.status === 404) {
        return deps.json({ error: 'Event not found.', code: 'NOT_FOUND' }, 404);
      }
      // RPC not applied yet.
      if (result.status === 400 || result.status === 404) return deps.json(off(), 404);
      return deps.json(off(), 404);
    }
    const payload = normalizeEventGroupChat(result.data);
    if (!payload) return deps.json(off(), 404);
    return deps.json(payload, 200, { 'Cache-Control': 'no-store' });
  } catch {
    return deps.json(off(), 404);
  }
}

export async function handleEventMyChats(
  request: Request,
  deps: EventChatDeps,
): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json({ error: 'Invalid or expired session.' }, 401);

  if (!(await deps.allowRateLimit(userId, 'event-my-chats', 60, 60))) {
    return deps.json({ error: 'Too many requests. Please slow down.' }, 429, { 'Retry-After': '60' });
  }

  try {
    const result = await deps.callUserRpc(EVENT_MY_CHATS_RPC, {}, token);
    if (!result.ok) {
      return deps.json({ items: [] }, 200, { 'Cache-Control': 'no-store' });
    }
    return deps.json(
      { items: normalizeEventMyChats(result.data) },
      200,
      { 'Cache-Control': 'private, max-age=20', Vary: 'Authorization' },
    );
  } catch {
    return deps.json({ items: [] }, 200, { 'Cache-Control': 'no-store' });
  }
}

export function eventChatDeps(
  env: SupabaseRpcEnv,
  helpers: Omit<EventChatDeps, 'callUserRpc'>,
): EventChatDeps {
  return {
    ...helpers,
    callUserRpc: (fn, args, token) => callUserRpc(fn, args, token, env),
  };
}
