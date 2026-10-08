/**
 * immigration-realtime — the chat hub's own Worker (wrangler.realtime.jsonc).
 *
 * Deployed separately from `immigration` and rarely: a code deploy restarts every Durable
 * Object and drops every WebSocket it holds, and the main Worker deploys several times a day.
 * This Worker holds the two object classes (ChatShard, ChatCoordinator), accepts socket upgrades
 * on /api/realtime/connect, and consumes the publish-retry queue. It has no Supabase
 * credentials: who may listen was decided by the main Worker when it signed the ticket.
 *
 *   browser ── wss /api/realtime/connect ──▶ Pages (REALTIME binding) ──▶ this Worker
 *              Sec-WebSocket-Protocol: himmih.chat.v1, t.<ticket>[, d.<device>]
 *                                                        │ verify the ticket (HMAC, exp, epoch)
 *                                                        └─▶ ChatShard v1:<channel>:<index>  /connect  ─▶ 101
 */

import { CHAT_HUB_SUBPROTOCOL, parseSubprotocols } from '../../src/lib/chatHub/protocol';
import { ChatCoordinator, shardNamespace, type CoordinatorEnv } from './coordinator';
import { consumeChatRetryBatch, CHAT_RETRY_QUEUE_NAME } from './retry';
import type { PublishEnv } from './publish';
import { shardObjectName } from './routing';
import { ChatShard, HUB_HEADER, type ShardEnv } from './shard';
import { ticketEpoch, ticketSecrets, verifyTicket } from './ticket';

export { ChatShard, ChatCoordinator };

export const CONNECT_PATH = '/api/realtime/connect';

export interface RealtimeEnv extends ShardEnv, CoordinatorEnv, PublishEnv {
  CHAT_SHARD: DurableObjectNamespace;
  CHAT_COORDINATOR: DurableObjectNamespace;
  CHAT_HUB_TICKET_SECRET?: string;
  CHAT_HUB_TICKET_SECRET_PREVIOUS?: string;
  CHAT_HUB_EPOCH?: string;
}

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } });

/** The upgrade: ticket from the subprotocol list, never the URL; the object from the ticket, never the client. */
export async function handleConnect(request: Request, env: RealtimeEnv, now: () => number = Date.now): Promise<Response> {
  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'Upgrade required.', code: 'UPGRADE_REQUIRED' }, 426);
  const { hub, ticket, device } = parseSubprotocols(request.headers.get('Sec-WebSocket-Protocol'));
  if (!hub || !ticket) return json({ error: 'Missing ticket.', code: 'TICKET_REQUIRED' }, 400);
  const claims = await verifyTicket(ticket, ticketSecrets(env), Math.floor(now() / 1000), ticketEpoch(env));
  if (!claims) return json({ error: 'Invalid or expired ticket.', code: 'TICKET_INVALID' }, 401);

  const ns = shardNamespace(env);
  if (!ns) return json({ error: 'Hub unavailable.', code: 'SERVER_ERROR' }, 503, { 'Retry-After': '30' });
  const stub = ns.get(ns.idFromName(shardObjectName(claims.ch, claims.s)));
  const headers: Record<string, string> = {
    Upgrade: 'websocket',
    Connection: 'Upgrade',
    [HUB_HEADER]: 'worker',
    'x-chat-channel': claims.ch,
    'x-chat-shard': String(claims.s),
    'x-chat-user': claims.sub,
    'x-chat-exp': String(claims.exp),
  };
  if (device) headers['x-chat-device'] = device;
  let response: Response;
  try {
    response = await stub.fetch('https://chat-shard.internal/connect', { headers });
  } catch {
    return json({ error: 'Hub unavailable.', code: 'SERVER_ERROR' }, 503, { 'Retry-After': '15' });
  }
  if (response.status === 101) return response;
  if (response.status === 503) {
    const body = await response.json().catch(() => null) as { retryAfterMs?: unknown } | null;
    const retryAfterMs = typeof body?.retryAfterMs === 'number' ? body.retryAfterMs : 10_000;
    return json({ error: 'This room is full right now.', code: 'SHARD_FULL', retryAfterMs }, 503, { 'Retry-After': String(Math.ceil(retryAfterMs / 1000)) });
  }
  await response.body?.cancel().catch(() => undefined);
  return json({ error: 'Could not open the connection.', code: 'SERVER_ERROR' }, 502);
}

export default {
  async fetch(request: Request, env: RealtimeEnv): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === CONNECT_PATH) return handleConnect(request, env);
    if (pathname === '/api/realtime/health') return json({ ok: true, subprotocol: CHAT_HUB_SUBPROTOCOL });
    return json({ error: 'Not found.' }, 404);
  },

  async queue(batch: MessageBatch<unknown>, env: RealtimeEnv): Promise<void> {
    if (batch.queue === CHAT_RETRY_QUEUE_NAME) {
      await consumeChatRetryBatch(batch, env);
      return;
    }
    console.error(JSON.stringify({ msg: 'queue_unknown', queue: batch.queue, size: batch.messages.length }));
    batch.retryAll({ delaySeconds: 300 });
  },
};
