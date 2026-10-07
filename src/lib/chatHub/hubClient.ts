/**
 * The one WebSocket in the application.
 *
 * Opens the chat hub's socket with the ticket in the subprotocol list (never in the URL),
 * parses what arrives into typed frames, and keeps the connection alive with a text `ping`
 * every HEARTBEAT_MS while the tab is visible — answered by the runtime without waking the
 * shard. Everything else (reconnects, tickets, gaps) is the transport's job
 * (src/lib/chatHub/transport.ts). src/lib/realtimeChatOnly.test.ts asserts this is the only
 * file that constructs a WebSocket.
 */

import { CHAT_HUB_SUBPROTOCOL, DEVICE_PROTOCOL_PREFIX, TICKET_PROTOCOL_PREFIX, type ClientFrame, type ServerFrame } from './protocol';

export interface HubSocketOptions {
  /** `wss://<host>/api/realtime/connect` */
  url: string;
  ticket: string;
  /** A per-tab id so a reconnecting tab replaces its own earlier socket (4409), not someone else's. */
  deviceId: string | null;
  heartbeatMs: number;
  onFrame(frame: ServerFrame): void;
  onOpen(): void;
  onClose(code: number, reason: string): void;
  /** Injected for tests; the browser's WebSocket otherwise. */
  WebSocketImpl?: typeof WebSocket;
  isVisible?: () => boolean;
  setInterval?: typeof globalThis.setInterval;
  clearInterval?: typeof globalThis.clearInterval;
}

export interface HubSocket {
  send(frame: ClientFrame): void;
  close(code?: number, reason?: string): void;
  readonly open: boolean;
}

const FRAME_TYPES = new Set(['hello', 'msg', 'batch', 'gap', 'catchup', 'rebalance', 'bye', 'del']);

/** A parsed server frame, or null for anything that is not one. Payload validation happens downstream. */
export function parseServerFrame(data: unknown): ServerFrame | null {
  if (typeof data !== 'string' || data.length > 1_000_000) return null;
  try {
    const parsed = JSON.parse(data) as { t?: unknown } | null;
    return parsed && typeof parsed === 'object' && typeof parsed.t === 'string' && FRAME_TYPES.has(parsed.t) ? (parsed as ServerFrame) : null;
  } catch {
    return null;
  }
}

export function openHubSocket(options: HubSocketOptions): HubSocket {
  const Impl = options.WebSocketImpl ?? globalThis.WebSocket;
  const protocols = [CHAT_HUB_SUBPROTOCOL, `${TICKET_PROTOCOL_PREFIX}${options.ticket}`];
  if (options.deviceId) protocols.push(`${DEVICE_PROTOCOL_PREFIX}${options.deviceId}`);
  const socket = new Impl(options.url, protocols);
  const setTimer = options.setInterval ?? globalThis.setInterval.bind(globalThis);
  const clearTimer = options.clearInterval ?? globalThis.clearInterval.bind(globalThis);
  const isVisible = options.isVisible ?? (() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
  let open = false;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stopHeartbeat = () => {
    if (heartbeat !== null) { clearTimer(heartbeat); heartbeat = null; }
  };

  socket.addEventListener('open', () => {
    open = true;
    heartbeat = setTimer(() => {
      if (!open) return;
      // A hidden tab lets the socket idle: mobile browsers suspend it anyway, and the shard
      // closes nothing for silence.
      if (isVisible()) {
        try { socket.send('ping'); } catch { /* closing */ }
      }
    }, options.heartbeatMs);
    options.onOpen();
  });
  socket.addEventListener('message', (event) => {
    if ((event as MessageEvent).data === 'pong') return;
    const frame = parseServerFrame((event as MessageEvent).data);
    if (frame) options.onFrame(frame);
  });
  socket.addEventListener('close', (event) => {
    open = false;
    stopHeartbeat();
    options.onClose((event as CloseEvent).code, (event as CloseEvent).reason ?? '');
  });
  socket.addEventListener('error', () => { /* the close event that follows carries the code */ });

  return {
    get open() { return open; },
    send(frame) {
      if (!open) return;
      try { socket.send(JSON.stringify(frame)); } catch { /* closing */ }
    },
    close(code = 1000, reason = 'client_close') {
      stopHeartbeat();
      try { socket.close(code, reason); } catch { /* already closed */ }
    },
  };
}
