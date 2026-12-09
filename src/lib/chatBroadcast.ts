import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';

/**
 * Live delivery of a message that was just inserted.
 *
 * The row stays in its own table: that is the history. Broadcast only tells the
 * people who already have that conversation open. Each topic is one conversation,
 * and it is private — Realtime checks `realtime.messages` before it lets a
 * socket join (see 20261117140000_chat_broadcast.sql).
 *
 * A group is `group:<group id>`. A direct thread is delivered on `dm:<user id>`
 * for each of the two participants, and a support thread on `support:<user id>`
 * for each of them. One inbox therefore holds two topics (its own direct mail
 * and its own support thread), not one topic per row of the conversation list:
 * a channel per pair would be one Realtime topic per contact, and the list is
 * already "everything addressed to this account".
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function topic(prefix: 'group' | 'dm' | 'support', id: string): string {
  if (!UUID.test(id)) throw new Error('chat broadcast topic requires a conversation id');
  return `${prefix}:${id.toLowerCase()}`;
}

/** The private topic for one group's new messages. */
export function groupBroadcastTopic(groupId: string): string {
  return topic('group', groupId);
}

/** The private topic that carries this account's own direct messages. */
export function directBroadcastTopic(userId: string): string {
  return topic('dm', userId);
}

/** The private topic that carries this account's own support messages. */
export function supportBroadcastTopic(userId: string): string {
  return topic('support', userId);
}

/**
 * The inserted row inside a database Broadcast.
 *
 * `realtime.send` may stamp its own id on the envelope. The message's id is the
 * one inside `record` — that is what dedupe compares, so the envelope id is ignored.
 */
export function rowFromBroadcast(message: { payload?: unknown } | null | undefined): Record<string, unknown> | null {
  const body = message?.payload;
  if (!body || typeof body !== 'object') return null;
  const record = (body as { record?: unknown }).record;
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  const row = record as Record<string, unknown>;
  return typeof row.id === 'string' && row.id.length > 0 ? row : null;
}

interface BroadcastChannel {
  on: (
    event: 'broadcast',
    filter: { event: 'INSERT' | 'UPDATE' },
    callback: (message: { payload?: unknown }) => void,
  ) => BroadcastChannel;
  subscribe: () => BroadcastChannel;
}

/** Attaches the INSERT listener. The caller subscribes the private channel and removes it on leave. */
export function onMessageInsert<T extends BroadcastChannel>(channel: T, onRow: (row: Record<string, unknown>) => void): T {
  channel.on('broadcast', { event: 'INSERT' }, (message) => {
    const row = rowFromBroadcast(message);
    if (row) onRow(row);
  });
  return channel;
}

/** Attaches the UPDATE listener (read receipts: is_read flipped for the sender). */
export function onMessageUpdate<T extends BroadcastChannel>(channel: T, onRow: (row: Record<string, unknown>) => void): T {
  channel.on('broadcast', { event: 'UPDATE' }, (message) => {
    const row = rowFromBroadcast(message);
    if (row) onRow(row);
  });
  return channel;
}

export type InboxChannelHandlers = {
  onInsert: (row: Record<string, unknown>) => void;
  /** Optional: visualized mark for rows this account sent. */
  onUpdate?: (row: Record<string, unknown>) => void;
};

/**
 * Joins one private inbox topic (INSERT, and UPDATE when onUpdate is set).
 *
 * supabase-js returns the channel it already has for a topic, and removeChannel
 * finishes after the caller returns. A remount therefore drops any channel still
 * registered under this topic before opening a new one, then attaches the listener
 * to the channel it actually subscribed.
 */
export async function openInsertChannel(
  topic: string,
  onRowOrHandlers: ((row: Record<string, unknown>) => void) | InboxChannelHandlers,
): Promise<RealtimeChannel> {
  const handlers: InboxChannelHandlers = typeof onRowOrHandlers === 'function'
    ? { onInsert: onRowOrHandlers }
    : onRowOrHandlers;
  const registered = `realtime:${topic}`;
  for (const channel of supabase.getChannels()) {
    if (channel.topic === registered) await supabase.removeChannel(channel);
  }
  const channel = supabase.channel(topic, { config: { private: true } });
  onMessageInsert(channel as BroadcastChannel, handlers.onInsert);
  if (handlers.onUpdate) onMessageUpdate(channel as BroadcastChannel, handlers.onUpdate);
  return channel.subscribe();
}
