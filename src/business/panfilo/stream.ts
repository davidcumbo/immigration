import { parseStoredProposals } from '../../lib/panfiloProposals';
import { applyRuntimeEvent, queuedTurnIds } from '../../lib/assistantRuntime';
import { postPanfiloTurn } from '../api';
import type { PanfiloLimit, PanfiloProposal, PanfiloUsage } from './types';

/**
 * Reads one Panfilo.ai for business turn (POST /api/biz/panfilo/turn) in the protocol every Panfilo.ai
 * chat speaks (worker/ai/turn.ts): start, proposals, delta, working, done, error — with ": keep-alive"
 * comments in between. Only the words the server wrote are kept; nothing here decides anything.
 */

export type PanfiloTurnErrorKind =
  | 'busy' | 'limit' | 'compliance' | 'session' | 'refused' | 'invalid' | 'unavailable'
  | 'upstream' | 'timeout' | 'interrupted' | 'empty' | 'network' | 'suspended';

export class PanfiloTurnError extends Error {
  constructor(readonly kind: PanfiloTurnErrorKind, readonly detail: string | null = null, readonly limit: PanfiloLimit | null = null) {
    super(kind);
    this.name = 'PanfiloTurnError';
  }
}

export interface PanfiloTurnIds {
  conversationId: string;
  userMessageId: string;
  assistantMessageId: string;
}

export interface PanfiloTurnOptions {
  orgId: string;
  message: string;
  /** The question's id, the same on every retry of it: a question already answered gets its answer back. */
  clientMessageId: string;
  language: string;
  signal?: AbortSignal;
  onStart?: (ids: PanfiloTurnIds) => void;
  onToken: (text: string) => void;
  onWorking?: (active: boolean) => void;
  onProposals?: (proposals: PanfiloProposal[]) => void;
}

const HEADERS_MS = 45_000;
const IDLE_MS = 20_000;
/** Matches immigration-panfilo RUNTIME_WAIT_MS — case SSE has no keep-alive until the first token. */
const QUEUED_MS = 120_000;
const STREAM_ERRORS = new Set(['upstream', 'timeout', 'interrupted', 'empty']);

function readLimit(value: unknown): PanfiloLimit | null {
  if (!value || typeof value !== 'object') return null;
  const limit = value as Record<string, unknown>;
  const type = ['session', 'week', 'advanced', 'credits'].includes(String(limit.type)) ? limit.type as PanfiloLimit['type'] : 'credits';
  return {
    type,
    resetsAt: typeof limit.resetsAt === 'string' ? limit.resetsAt : null,
    planName: typeof limit.planName === 'string' ? limit.planName : null,
    cost: Number(limit.cost) || 0,
    balance: Number(limit.balance) || 0,
  };
}

/** A refusal before the stream opened, by what the server said it was. */
async function refusal(response: Response): Promise<PanfiloTurnError> {
  const body = await response.json().catch(() => null) as { error?: unknown; code?: unknown; limit?: unknown } | null;
  const detail = typeof body?.error === 'string' ? body.error : null;
  if (response.status === 409 && body?.code === 'busy') return new PanfiloTurnError('busy', detail);
  if (response.status === 429 && body?.limit) return new PanfiloTurnError('limit', detail, readLimit(body.limit));
  if (response.status === 429) return new PanfiloTurnError('busy', detail);
  if (response.status === 423) return new PanfiloTurnError('compliance', detail);
  if (response.status === 401) return new PanfiloTurnError('session', detail);
  if (response.status === 403 || response.status === 404) return new PanfiloTurnError('refused', detail);
  if (response.status === 400 || response.status === 413) return new PanfiloTurnError('invalid', detail);
  return new PanfiloTurnError('unavailable', detail);
}

function readProposals(items: unknown): PanfiloProposal[] {
  return parseStoredProposals(items).map(({ tool, summary, args, token, expiresAt, target }) => ({
    tool, summary, args, token, expiresAt, ...(target ? { target } : {}),
  }));
}

/** The Business session is a cookie. This stream stays on the Business host. */
async function openBusinessCaseStream(
  caseId: string,
  onEvent: (type: string, data: unknown) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`/api/biz/panfilo/stream?caseId=${encodeURIComponent(caseId)}`, {
    method: 'GET',
    credentials: 'same-origin',
    headers: { Accept: 'text/event-stream' },
    signal,
  });
  if (!res.ok || !res.body) throw new PanfiloTurnError(res.status === 401 ? 'session' : 'unavailable');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let eventType = 'message';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split('\n');
    buffer = chunks.pop() || '';
    for (const line of chunks) {
      if (line.startsWith('event:')) {
        eventType = line.slice(6).trim() || 'message';
        continue;
      }
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      let data: unknown = raw;
      try { data = JSON.parse(raw); } catch { /* keep the string */ }
      onEvent(eventType, data);
      eventType = 'message';
    }
  }
}

const pageHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** The answer, its ids and the usage after settling (null when the settlement was slow). */
export async function streamPanfiloTurn(options: PanfiloTurnOptions): Promise<PanfiloTurnIds & { text: string; usage: PanfiloUsage | null }> {
  const controller = new AbortController();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  // Our clock runs only while the page is visible (a locked phone runs no timers); a stream lost
  // while hidden is "suspended" and the page simply asks again with the same question id.
  let windowMs = HEADERS_MS;
  let stalled = false;
  let hiddenSinceByte = pageHidden();
  let clock: ReturnType<typeof setTimeout> | undefined;
  const stop = () => { if (clock !== undefined) clearTimeout(clock); clock = undefined; };
  const restart = () => {
    stop();
    if (pageHidden()) return;
    clock = setTimeout(() => { stalled = true; controller.abort(); }, windowMs);
  };
  const onVisibility = () => { if (pageHidden()) { hiddenSinceByte = true; stop(); } else restart(); };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);

  try {
    restart();
    const response = await postPanfiloTurn({
      org_id: options.orgId,
      message: options.message,
      clientMessageId: options.clientMessageId,
      language: options.language,
      clientDateTime: new Date().toISOString(),
      clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }, controller.signal);
    windowMs = IDLE_MS;
    hiddenSinceByte = pageHidden();
    restart();
    if (response.status === 202) {
      const queued = await response.json().catch(() => null) as { caseId?: string; conversationId?: string; eventId?: string; clientMessageId?: string } | null;
      const ids = queuedTurnIds(queued);
      if (!queued?.caseId || !ids) throw new PanfiloTurnError('unavailable');
      options.onStart?.(ids);
      windowMs = QUEUED_MS;
      restart();
      let answer = '';
      let streamed = false;
      let failed = false;
      const end = new AbortController();
      const onAbort = () => end.abort();
      controller.signal.addEventListener('abort', onAbort);
      options.signal?.addEventListener('abort', onAbort);
      try {
        await openBusinessCaseStream(queued.caseId, (type, data) => {
          restart();
          if (
            data && typeof data === 'object'
            && (type === 'agent_response' || type === 'agent_error' || type === 'approval_required')
          ) {
            const turnId = (data as { turn_event_id?: unknown }).turn_event_id;
            if (typeof turnId === 'string' && turnId && turnId !== ids.assistantMessageId) return;
          }
          if (type === 'agent_error') failed = true;
          const next = applyRuntimeEvent({ text: answer, streamed }, type, data);
          answer = next.text;
          streamed = next.streamed;
          if (next.delta) options.onToken(next.delta);
          if (next.done) end.abort();
        }, end.signal);
      } catch {
        // Aborting the stream after the answer is the end of the turn.
      } finally {
        controller.signal.removeEventListener('abort', onAbort);
      }
      if (failed && !answer.trim()) throw new PanfiloTurnError('unavailable');
      if (!answer.trim()) throw new PanfiloTurnError(stalled ? 'timeout' : 'empty');
      return { ...ids, text: answer, usage: null };
    }
    if (!response.ok || !response.body) throw await refusal(response);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let ids: PanfiloTurnIds | null = null;
    let text = '';
    while (true) {
      const { done, value } = await reader.read();
      hiddenSinceByte = pageHidden();
      restart();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';
      for (const raw of events) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        let event: Record<string, unknown>;
        try {
          event = JSON.parse(line.slice(5).trim());
        } catch {
          continue;
        }
        if (event.type === 'start') {
          ids = { conversationId: String(event.conversationId), userMessageId: String(event.userMessageId), assistantMessageId: String(event.assistantMessageId) };
          options.onStart?.(ids);
        } else if (event.type === 'proposals') {
          options.onProposals?.(readProposals(event.items));
        } else if (event.type === 'delta' && typeof event.text === 'string') {
          text += event.text;
          options.onToken(event.text);
        } else if (event.type === 'working') {
          options.onWorking?.(event.active !== false);
        } else if (event.type === 'done') {
          if (!ids) throw new PanfiloTurnError('unavailable');
          // The server's final text wins: it removed links it may not keep, or cut an answer that ran out of room.
          const answer = typeof event.text === 'string' ? event.text : text;
          if (!answer.trim()) throw new PanfiloTurnError('empty');
          return { ...ids, text: answer, usage: event.usage && typeof event.usage === 'object' ? event.usage as PanfiloUsage : null };
        } else if (event.type === 'error') {
          const code = String(event.code ?? '');
          throw new PanfiloTurnError(STREAM_ERRORS.has(code) ? code as PanfiloTurnErrorKind : 'unavailable');
        }
      }
    }
    throw new PanfiloTurnError('interrupted');
  } catch (error) {
    if (error instanceof PanfiloTurnError) throw error;
    if (options.signal?.aborted) throw error;
    if (hiddenSinceByte) throw new PanfiloTurnError('suspended');
    if (stalled) throw new PanfiloTurnError('timeout');
    throw new PanfiloTurnError('network');
  } finally {
    stop();
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
  }
}
