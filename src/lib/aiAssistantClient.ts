import { supabase } from './supabase';
import { AiLimitError, INSUFFICIENT_CREDITS_MESSAGE, decodeUsageHeader, parseLimitFromBody } from './aiClient';
import type { AiUsageStatus } from './aiUsageClient';
import { parseStoredProposals } from './panfiloProposals';
import { parseProposalPreview, type ProposalPreview } from './relocationClient';
import { isWireRecord, wireOneOf, type WireRecord } from './schedulingWire';
import { timeoutSignal } from './timeoutSignal';
import { platformUrl } from './platform';
import { applyRuntimeEvent, queuedTurnIds } from './assistantRuntime';
import { openPanfiloCaseStream } from './panfiloCases';

/**
 * Browser client for the v2 assistant (/api/ai/*): the journey's Panfilo.ai chat with the
 * prompt, the history and the money owned by the server. The page sends only the new message.
 *
 * Whether v2 is on for this account is the server's call (flag AI_ASSISTANT_V2): while it is off
 * every route answers 404 with code "assistant_off", surfaced here as `available: false` or an
 * AssistantError of kind "assistant_off", so the page can keep using /api/chat.
 *
 * Every failure is an AssistantError whose `kind` says what happened, and so whether trying again
 * can help — the journey chats act on it in useAssistantTurn (rules in assistantTurnRetry.ts).
 */

/**
 * The panel's two chats: `discovery` is the Painel de Viagem's one general Panfilo.ai (the Início
 * tab's chat — it also reads the plan and proposes changes), `interview` the interview simulator.
 * The Relocação tab's own chat ("dashboard") is gone from the browser; the server still answers it
 * only for an older browser.
 */
export type JourneyAssistant = 'discovery' | 'interview';

/** A change to the plan Panfilo.ai asked for; runs only after the member confirms it (relocationClient.ts). */
export interface AssistantProposal {
  tool: string;
  summary: string;
  args: Record<string, unknown>;
  token: string;
  expiresAt: number;
  /** What the change acts on (one task, the plan, one service's booking): one card per target. */
  target?: string;
  /** What the change would really be, when the server read it (a booking, a request for quotes, a quote): the card shows it. */
  preview?: ProposalPreview;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  /** Open confirmation cards stored with this answer (reload redraws the forms). */
  proposals?: AssistantProposal[];
}

export interface AssistantConversation {
  id: string;
  title: string;
  messages: AssistantMessage[];
  truncated: boolean;
}

export interface AssistantTurnIds {
  conversationId: string;
  userMessageId: string;
  assistantMessageId: string;
}

export interface AssistantTurnResult extends AssistantTurnIds {
  /**
   * The answer as the server stored it — the caller shows this, not its own concatenation of
   * the deltas, which can differ (see the 'done' event). Never empty: a turn that completed
   * with nothing visible fails as "empty".
   */
  text: string;
}

/**
 * Why a call to the assistant failed:
 * - network: the request never reached the server, or the stream broke on the way (offline, 4G ↔ Wi-Fi)
 * - timeout: no answer in time — our own clock, or the server's deadline for the answer to start
 * - suspended: the stream died while the page was hidden (a locked phone, another app)
 * - busy: another answer of this account is still being written (409 + Retry-After)
 * - limit: too many requests — or, with `limitError`, the plan and the credits ran out
 * - compliance: the account is locked until the verification the administration asked for
 * - session: no session, or the server refused it
 * - invalid: the request cannot succeed as it is (a document that is gone, too large, unreadable)
 * - unavailable / upstream: the assistant, or every model provider, is down for now
 * - interrupted / empty: the answer broke off, or the model finished with nothing to show
 * - assistant_off: v2 is off for this account — the page answers through /api/chat
 */
export type AssistantErrorKind =
  | 'network'
  | 'timeout'
  | 'suspended'
  | 'busy'
  | 'limit'
  | 'compliance'
  | 'session'
  | 'invalid'
  | 'unavailable'
  | 'upstream'
  | 'interrupted'
  | 'empty'
  | 'assistant_off';

const UNAVAILABLE_MESSAGE = 'O assistente de IA está temporariamente indisponível. Tenta novamente em instantes.';

/** For logs and for code that prints `message`; the chats say it in the member's language from the kind. */
const DEFAULT_MESSAGES: Record<AssistantErrorKind, string> = {
  network: 'Sem ligação ao assistente de IA.',
  timeout: 'O assistente demorou demasiado tempo a responder.',
  suspended: 'A resposta parou enquanto a página estava em segundo plano.',
  busy: 'Já há uma resposta a ser escrita. Espera que termine e tenta de novo.',
  limit: 'Limite de mensagens de IA atingido. Tenta novamente em instantes.',
  compliance: 'Conta bloqueada até concluíres a verificação pedida pela administração.',
  session: 'Sessão inválida ou expirada. Inicia sessão novamente.',
  invalid: 'Mensagem inválida.',
  unavailable: UNAVAILABLE_MESSAGE,
  upstream: UNAVAILABLE_MESSAGE,
  interrupted: 'A resposta foi interrompida. Tenta novamente.',
  empty: 'Sem resposta válida do assistente.',
  assistant_off: 'O assistente v2 não está ativo para esta conta.',
};

export class AssistantError extends Error {
  readonly kind: AssistantErrorKind;
  /** The HTTP status of a refusal; null for a failure inside the stream or on the network. */
  readonly status: number | null;
  /** How long the server asked to wait (Retry-After), when it said. */
  readonly retryAfterMs: number | null;
  /** The server's own words (or the page's), when they say what to fix. */
  readonly detail: string | null;
  /** A plan or credit limit, with what the usage banner draws; null for any other refusal. */
  readonly limitError: AiLimitError | null;

  constructor(
    kind: AssistantErrorKind,
    details: { status?: number; retryAfterMs?: number | null; detail?: string | null; limitError?: AiLimitError | null } = {},
  ) {
    super(details.detail || DEFAULT_MESSAGES[kind]);
    this.name = 'AssistantError';
    this.kind = kind;
    this.status = details.status ?? null;
    this.retryAfterMs = details.retryAfterMs ?? null;
    this.detail = details.detail ?? null;
    this.limitError = details.limitError ?? null;
  }
}

export function isAssistantOff(error: unknown): boolean {
  return error instanceof AssistantError && error.kind === 'assistant_off';
}

/**
 * Any failure of a turn as an AssistantError — the /api/chat path throws its own: a platform
 * limit keeps its banner data, and a raw fetch failure (a TypeError) is the network.
 */
export function toAssistantError(error: unknown): AssistantError {
  if (error instanceof AssistantError) return error;
  if (error instanceof AiLimitError) return new AssistantError('limit', { status: 429, detail: error.message, limitError: error });
  if (error instanceof TypeError) return new AssistantError('network');
  return new AssistantError('unavailable', { detail: error instanceof Error && error.message ? error.message : null });
}

async function authHeaders(withJson: boolean): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new AssistantError('session');
  return { Authorization: `Bearer ${token}`, ...(withJson ? { 'Content-Type': 'application/json' } : {}) };
}

/** One fresh token, for a turn the server refused as signed out (401): true when there is one. */
export async function refreshAssistantSession(): Promise<boolean> {
  try {
    const { data, error } = await supabase.auth.refreshSession();
    return !error && !!data.session;
  } catch {
    return false;
  }
}

/** A refusal (any answer that is not a stream or a 2xx) as the AssistantError it means. `body` is its JSON, or null. */
function errorFromRefusal(response: Response, body: unknown): AssistantError {
  const fields: WireRecord = isWireRecord(body) ? body : {};
  const detail = typeof fields.error === 'string' && fields.error ? fields.error : null;
  const code = typeof fields.code === 'string' ? fields.code : null;
  const retryAfter = response.headers.get('Retry-After');
  const retrySeconds = retryAfter === null ? Number.NaN : Number(retryAfter);
  const details = {
    status: response.status,
    detail,
    retryAfterMs: Number.isFinite(retrySeconds) && retrySeconds >= 0 ? retrySeconds * 1000 : null,
  };
  switch (response.status) {
    case 401:
      return new AssistantError('session', details);
    // The flag gate says "assistant_off" (an older Worker only "Not found."); any other 404 is a
    // thing that is not there, such as a document handed to the officer.
    case 404:
      return new AssistantError(code === 'assistant_off' || detail === 'Not found.' ? 'assistant_off' : 'invalid', details);
    // Busy: another answer of this account is being written, for as long as Retry-After says (an
    // older Worker sent no code). Any other 409 is about the request itself (a document without a file).
    case 409:
      return new AssistantError(code === 'busy' || details.retryAfterMs !== null ? 'busy' : 'invalid', details);
    case 423:
      return new AssistantError('compliance', details);
    case 429: {
      const limit = parseLimitFromBody(body);
      return new AssistantError('limit', { ...details, limitError: limit ? new AiLimitError(detail ?? INSUFFICIENT_CREDITS_MESSAGE, limit) : null });
    }
    case 502:
      return new AssistantError('upstream', details);
    default:
      return new AssistantError(response.status >= 400 && response.status < 500 ? 'invalid' : 'unavailable', details);
  }
}

/** Reads and deletes that must never hang the page. */
const READ_TIMEOUT_MS = 15_000;
/** The review reads the file and runs a vision model the server retries once (2 × 25 s). */
const REVIEW_TIMEOUT_MS = 90_000;

/** A JSON call bounded by `timeoutMs`: past it the call is a "timeout", and one that never arrives the "network". */
async function requestJson(path: string, init: RequestInit, timeoutMs: number): Promise<{ response: Response; data: unknown }> {
  const signal = timeoutSignal(timeoutMs);
  try {
    const response = await fetch(platformUrl(path), { ...init, signal });
    // A body that is not JSON (a proxy's error page) is no body; only the clock running out is a failure.
    const data: unknown = await response.json().catch((error: unknown) => {
      if (signal.aborted) throw error;
      return null;
    });
    return { response, data };
  } catch {
    throw new AssistantError(signal.aborted ? 'timeout' : 'network');
  }
}

function toConversation(raw: any): AssistantConversation {
  const messages = Array.isArray(raw?.messages) ? raw.messages : [];
  return {
    id: String(raw.id),
    title: typeof raw.title === 'string' ? raw.title : '',
    truncated: raw.truncated === true,
    messages: messages
      .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
      .map((m: any) => {
        const proposals = m.role === 'assistant' ? parseStoredProposals(m.proposals).map((item) => {
          const preview = parseProposalPreview(item.preview);
          return {
            tool: item.tool,
            summary: item.summary,
            args: item.args,
            token: item.token,
            expiresAt: item.expiresAt,
            ...(item.target ? { target: item.target } : {}),
            ...(preview ? { preview } : {}),
          } satisfies AssistantProposal;
        }) : [];
        return {
          id: String(m.id),
          role: m.role,
          content: m.content,
          createdAt: Number(m.createdAt) || 0,
          ...(proposals.length > 0 ? { proposals } : {}),
        };
      }),
  };
}

/**
 * The account's journey conversation of one kind. The first read on the server copies the
 * conversation stored before v2 into it, so the page always shows the real history.
 */
export async function getJourneyConversation(
  kind: JourneyAssistant,
  /** `messages: 1` asks for no more than the oldest line — enough to know a conversation exists. */
  options: { messages?: number } = {},
): Promise<{ available: false } | { available: true; conversation: AssistantConversation | null }> {
  const limit = options.messages ? `&limit=${Math.min(Math.max(Math.floor(options.messages), 1), 999)}` : '';
  const { response, data } = await requestJson(
    `/api/ai/conversation?kind=${encodeURIComponent(kind)}${limit}`,
    { headers: await authHeaders(false) },
    READ_TIMEOUT_MS,
  );
  if (!response.ok) {
    const error = errorFromRefusal(response, data);
    if (error.kind === 'assistant_off') return { available: false };
    throw error;
  }
  if (!isWireRecord(data) || data.status !== 'ok') throw new AssistantError('unavailable');
  return { available: true, conversation: data.conversation ? toConversation(data.conversation) : null };
}

export async function deleteAssistantConversation(id: string): Promise<void> {
  const { response, data } = await requestJson(
    '/api/ai/conversation/delete',
    { method: 'POST', headers: await authHeaders(true), body: JSON.stringify({ id }) },
    READ_TIMEOUT_MS,
  );
  // 404: nothing to delete — the conversation is already gone, or v2 is off for this account.
  if (!response.ok && response.status !== 404) throw errorFromRefusal(response, data);
}

/** One row from GET /api/ai/conversations (includes archived threads for Muse history). */
export interface AiConversationSummary {
  id: string;
  kind: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  archived: boolean;
}

export async function listAiConversations(options: {
  kind?: JourneyAssistant | string;
  limit?: number;
  before?: number;
} = {}): Promise<{ available: false } | { available: true; conversations: AiConversationSummary[]; nextBefore: number | null }> {
  const params = new URLSearchParams();
  if (options.kind) params.set('kind', options.kind);
  if (options.limit) params.set('limit', String(Math.min(Math.max(Math.floor(options.limit), 1), 50)));
  if (options.before) params.set('before', String(Math.floor(options.before)));
  const query = params.toString();
  const { response, data } = await requestJson(
    `/api/ai/conversations${query ? `?${query}` : ''}`,
    { headers: await authHeaders(false) },
    READ_TIMEOUT_MS,
  );
  if (!response.ok) {
    const error = errorFromRefusal(response, data);
    if (error.kind === 'assistant_off') return { available: false };
    throw error;
  }
  if (!isWireRecord(data) || !Array.isArray(data.conversations)) throw new AssistantError('unavailable');
  const conversations = data.conversations.flatMap((raw) => {
    if (!isWireRecord(raw) || typeof raw.id !== 'string') return [];
    return [{
      id: String(raw.id),
      kind: String(raw.kind ?? ''),
      title: String(raw.title ?? ''),
      createdAt: Number(raw.createdAt) || 0,
      updatedAt: Number(raw.updatedAt) || 0,
      messageCount: Number(raw.messageCount) || 0,
      archived: raw.archived === true || raw.archived === 1,
    } satisfies AiConversationSummary];
  });
  const nextBefore = typeof data.nextBefore === 'number' ? data.nextBefore : null;
  return { available: true, conversations, nextBefore };
}

/** Archives the active discovery/interview thread and opens a blank one (history kept). */
export async function startAiConversation(
  kind: JourneyAssistant,
  opening?: string,
): Promise<AiConversationSummary> {
  const { response, data } = await requestJson(
    '/api/ai/conversation/new',
    {
      method: 'POST',
      headers: await authHeaders(true),
      body: JSON.stringify({ kind, ...(opening ? { opening } : {}) }),
    },
    READ_TIMEOUT_MS,
  );
  if (!response.ok) throw errorFromRefusal(response, data);
  if (!isWireRecord(data) || typeof data.id !== 'string') throw new AssistantError('unavailable');
  return {
    id: String(data.id),
    kind: String(data.kind ?? kind),
    title: String(data.title ?? ''),
    createdAt: Number(data.createdAt) || 0,
    updatedAt: Number(data.updatedAt) || 0,
    messageCount: Number(data.messageCount) || 0,
    archived: false,
  };
}

/** Makes an older conversation the active "latest" for by-kind / turns. */
export async function activateAiConversation(id: string): Promise<AiConversationSummary> {
  const { response, data } = await requestJson(
    '/api/ai/conversation/activate',
    { method: 'POST', headers: await authHeaders(true), body: JSON.stringify({ id }) },
    READ_TIMEOUT_MS,
  );
  if (!response.ok) throw errorFromRefusal(response, data);
  if (!isWireRecord(data) || typeof data.id !== 'string') throw new AssistantError('unavailable');
  return {
    id: String(data.id),
    kind: String(data.kind ?? ''),
    title: String(data.title ?? ''),
    createdAt: Number(data.createdAt) || 0,
    updatedAt: Number(data.updatedAt) || 0,
    messageCount: Number(data.messageCount) || 0,
    archived: false,
  };
}

/** Loads one conversation by id (for switching Muse history threads). */
export async function getAiConversationById(
  id: string,
  options: { messages?: number } = {},
): Promise<{ available: false } | { available: true; conversation: AssistantConversation | null }> {
  const limit = options.messages ? `&limit=${Math.min(Math.max(Math.floor(options.messages), 1), 999)}` : '';
  const { response, data } = await requestJson(
    `/api/ai/conversation?id=${encodeURIComponent(id)}${limit}`,
    { headers: await authHeaders(false) },
    READ_TIMEOUT_MS,
  );
  if (!response.ok) {
    const error = errorFromRefusal(response, data);
    if (error.kind === 'assistant_off') return { available: false };
    throw error;
  }
  if (!isWireRecord(data)) throw new AssistantError('unavailable');
  return { available: true, conversation: data.id ? toConversation(data) : null };
}

const REVIEW_STATUSES = ['approved', 'rejected', 'needs_correction'] as const;

export interface DocumentReviewResult {
  status: (typeof REVIEW_STATUSES)[number];
  feedback: string;
  suggestions: string[];
  /** True only for a verdict the server recorded with its signature. */
  aiVerified: boolean;
}

/**
 * Asks the server to analyse one journey document from its stored file. The server records the
 * verdict itself; the page only displays what comes back.
 */
export async function reviewJourneyDocument(documentId: string, language: string): Promise<DocumentReviewResult> {
  const { response, data } = await requestJson(
    '/api/ai/document-review',
    { method: 'POST', headers: await authHeaders(true), body: JSON.stringify({ documentId, language }) },
    REVIEW_TIMEOUT_MS,
  );
  if (!response.ok) throw errorFromRefusal(response, data);
  const review: WireRecord = isWireRecord(data) ? data : {};
  const status = wireOneOf(REVIEW_STATUSES, review.status);
  if (!status) throw new AssistantError('unavailable');
  return {
    status,
    feedback: typeof review.feedback === 'string' ? review.feedback : '',
    suggestions: Array.isArray(review.suggestions) ? review.suggestions.map(String) : [],
    aiVerified: review.aiVerified === true,
  };
}

/**
 * The stream's clocks. Before the response arrives the server takes the lock, reads the
 * context and reserves the money — normally 1–3 s, bounded on its side at about 40 s when the
 * database is slow. Once a streaming body has arrived, no byte for `idleMs` means the connection
 * died: the server sends a keep-alive comment at most every 5 s for the whole turn.
 *
 * A `202` hands the turn to apps/ai via the case session. That path has no keep-alive on the
 * SSE until the first token (container cold start + LangGraph can take a minute), so `queuedMs`
 * matches the panfilo consumer's wait (120 s) and restarts on every case-session event.
 */
interface StreamWindows {
  headersMs: number;
  idleMs: number;
  queuedMs: number;
}
const STREAM_WINDOWS: Readonly<StreamWindows> = Object.freeze({
  headersMs: 45_000,
  idleMs: 20_000,
  queuedMs: 120_000,
});
let streamWindows: StreamWindows = { ...STREAM_WINDOWS };
export function __setAssistantStreamWindowsForTests(windows: Partial<StreamWindows> = {}): void {
  streamWindows = { ...STREAM_WINDOWS, ...windows };
}

/** What a stream's `error` event may say; anything else is the assistant being unavailable. */
const STREAM_ERROR_KINDS = ['upstream', 'timeout', 'interrupted', 'empty'] as const;

const pageIsHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export interface AssistantTurnOptions {
  assistant: JourneyAssistant;
  message: string;
  /**
   * The question's own id (its bubble's), the same for every retry of it: the server stores the
   * question under it, and answers a question it already answered with what it stored.
   */
  clientMessageId?: string;
  language: string;
  signal?: AbortSignal;
  onToken: (token: string) => void;
  /** Tools are running after the words written so far (true), or they ran and nothing more follows (false). */
  onWorking?: (active: boolean) => void;
  /** The ids the server gives this exchange — the stored ones on a replay — before the first token. */
  onStart?: (ids: AssistantTurnIds) => void;
  /** The usage snapshot: once after the reservation, once more after settling. */
  onUsage?: (usage: AiUsageStatus) => void;
  /** The panel chat (`discovery`) only: the proposals the server minted this turn, before the answer streams. */
  onProposals?: (proposals: AssistantProposal[]) => void;
  /** Interview simulation only: the persona and the mode the user picked. */
  interview?: { role: 'emigration_agent' | 'embassy_agent' | 'asylum_agent'; mode: 'interview' | 'doubts' };
  /** Interview simulation only: a journey document the candidate hands to the officer. */
  documentId?: string;
  /**
   * Discovery CV-for-job: vacancy UUID for the Worker to attach `/jobs/{id}` for tools.
   * Never shown in the chat bubble — the visible message is title-only.
   */
  jobId?: string;
  /**
   * The panel chat only: a specialist answered a request for proposals (src/lib/panfiloUpdates.ts).
   * The server writes the question itself, from the requests it reads as the member.
   */
  panfiloEvent?: { recipientId: string };
}

/** The answer — or, for a `panfiloEvent`, null when the server had nothing (any more) to explain. */
export async function streamAssistantTurn(options: AssistantTurnOptions): Promise<AssistantTurnResult | null> {
  const controller = new AbortController();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  // Our own clock runs only while the page is visible: a hidden page (a locked phone, another app)
  // runs no timers and may lose its socket, so the clock stops there and restarts in full on the
  // way back. A stream that fails with no byte since the page was hidden is "suspended" — the page
  // lost it, not the server — and the chat sends it again.
  let windowMs = streamWindows.headersMs;
  let stalledByUs = false;
  let hiddenSinceLastByte = pageIsHidden();
  let clock: ReturnType<typeof setTimeout> | undefined;
  const stopClock = () => {
    if (clock !== undefined) clearTimeout(clock);
    clock = undefined;
  };
  const restartClock = () => {
    stopClock();
    if (pageIsHidden()) return;
    clock = setTimeout(() => {
      stalledByUs = true;
      controller.abort();
    }, windowMs);
  };
  const onVisibilityChange = () => {
    if (pageIsHidden()) {
      hiddenSinceLastByte = true;
      stopClock();
    } else {
      restartClock();
    }
  };
  const watchesVisibility = typeof document !== 'undefined';
  if (watchesVisibility) document.addEventListener('visibilitychange', onVisibilityChange);

  try {
    // Started only now: reading the session can wait for a token refresh, which is not the server's silence.
    const headers = await authHeaders(true);
    restartClock();
    const response = await fetch(platformUrl('/api/ai/turn'), {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        assistant: options.assistant,
        message: options.message,
        ...(options.clientMessageId ? { clientMessageId: options.clientMessageId } : {}),
        language: options.language,
        ...(options.interview ? { role: options.interview.role, mode: options.interview.mode } : {}),
        ...(options.documentId ? { documentId: options.documentId } : {}),
        ...(options.jobId ? { jobId: options.jobId } : {}),
        ...(options.panfiloEvent ? { event: { kind: 'panfilo_update', recipientId: options.panfiloEvent.recipientId } } : {}),
        // The model has no notion of "today"; the server writes it into the prompt's state section.
        clientDateTime: new Date().toISOString(),
        clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    });
    // The response has arrived: from here every chunk, keep-alive comments included, restarts the idle window.
    windowMs = streamWindows.idleMs;
    hiddenSinceLastByte = pageIsHidden();
    restartClock();
    if (options.panfiloEvent && response.status === 204) return null;
    if (response.status === 202) {
      const queued = await response.json().catch(() => null) as { caseId?: string; conversationId?: string; eventId?: string; clientMessageId?: string; error?: string } | null;
      const ids = queuedTurnIds(queued);
      if (!queued?.caseId || !ids) throw new AssistantError('unavailable');
      options.onStart?.(ids);
      // Case-session SSE has no keep-alive until the first token; use the queued window.
      windowMs = streamWindows.queuedMs;
      restartClock();
      let answer = '';
      let streamed = false;
      let failed = false;
      const stop = new AbortController();
      const onAbort = () => stop.abort();
      controller.signal.addEventListener('abort', onAbort);
      try {
        await openPanfiloCaseStream(queued.caseId, (type, data) => {
          restartClock();
          // Ignore terminals from a previous turn that still sit on the case session.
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
          if (next.done) stop.abort();
        }, stop.signal);
      } catch {
        // The stream ends when the answer arrives and we abort it.
      } finally {
        controller.signal.removeEventListener('abort', onAbort);
      }
      if (failed && !answer.trim()) throw new AssistantError('unavailable');
      if (!answer.trim()) throw new AssistantError(stalledByUs ? 'timeout' : 'empty');
      return { ...ids, text: answer };
    }
    if (!response.ok || !response.body) throw errorFromRefusal(response, await response.json().catch(() => null));

    const reservedUsage = decodeUsageHeader(response);
    if (reservedUsage) options.onUsage?.(reservedUsage);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let ids: AssistantTurnIds | null = null;
    let text = '';

    while (true) {
      const { done, value } = await reader.read();
      hiddenSinceLastByte = pageIsHidden();
      restartClock();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';
      for (const raw of events) {
        const line = raw.trim();
        // A keep-alive comment carries nothing: its bytes have already restarted the clock.
        if (!line.startsWith('data:')) continue;
        let event: any;
        try {
          event = JSON.parse(line.slice(5).trim());
        } catch {
          continue;
        }
        if (event.type === 'start') {
          ids = { conversationId: String(event.conversationId), userMessageId: String(event.userMessageId), assistantMessageId: String(event.assistantMessageId) };
          options.onStart?.(ids);
        } else if (event.type === 'proposals') {
          const items = Array.isArray(event.items) ? event.items : [];
          options.onProposals?.(items
            .filter((item: any) => item && typeof item.tool === 'string' && typeof item.token === 'string' && typeof item.summary === 'string')
            .map((item: any) => {
              const preview = parseProposalPreview(item.preview);
              return {
                tool: item.tool,
                summary: item.summary,
                args: item.args && typeof item.args === 'object' ? item.args : {},
                token: item.token,
                expiresAt: Number(item.expiresAt) || 0,
                ...(typeof item.target === 'string' ? { target: item.target } : {}),
                ...(preview ? { preview } : {}),
              };
            }));
        } else if (event.type === 'delta' && typeof event.text === 'string') {
          text += event.text;
          options.onToken(event.text);
        } else if (event.type === 'working') {
          options.onWorking?.(event.active !== false);
        } else if (event.type === 'done') {
          if (event.usage) options.onUsage?.(event.usage as AiUsageStatus);
          if (!ids) throw new AssistantError('unavailable');
          // The server's final text wins when it sends one: it cut an answer that ran out of
          // room back to its last complete sentence, or removed context the model echoed. A
          // replay (a question the server had already answered) arrives the same way.
          const answer = typeof event.text === 'string' ? event.text : text;
          if (!answer.trim()) throw new AssistantError('empty');
          return { ...ids, text: answer };
        } else if (event.type === 'error') {
          const detail = typeof event.message === 'string' && event.message ? event.message : null;
          throw new AssistantError(wireOneOf(STREAM_ERROR_KINDS, event.code) ?? 'unavailable', { detail });
        }
      }
    }
    throw new AssistantError('interrupted');
  } catch (error) {
    if (error instanceof AssistantError) throw error;
    // The caller's own cancellation stays an AbortError: nothing went wrong.
    if (options.signal?.aborted) throw error;
    if (hiddenSinceLastByte) throw new AssistantError('suspended');
    if (stalledByUs) throw new AssistantError('timeout');
    if (error instanceof TypeError) throw new AssistantError('network');
    throw error;
  } finally {
    stopClock();
    if (watchesVisibility) document.removeEventListener('visibilitychange', onVisibilityChange);
  }
}
