import { supabase } from './supabase';
import { AiLimitError, INSUFFICIENT_CREDITS_MESSAGE, decodeUsageHeader, parseLimitFromBody } from './aiClient';
import type { AiUsageStatus } from './aiUsageClient';
import { parseProposalPreview, type BookingProposalPreview } from './relocationClient';

/**
 * Browser client for the v2 assistant (/api/ai/*): the journey's Panfilo.ai chat with the
 * prompt, the history and the money owned by the server. The page sends only the new message.
 *
 * Whether v2 is on for this account is the server's call (flag AI_ASSISTANT_V2): every route
 * answers 404 when it is not, surfaced here as `available: false` or AssistantUnavailableError
 * so the page can keep using /api/chat.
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
  /** What the change would really be, when the server read it (a booking): the card shows it. */
  preview?: BookingProposalPreview;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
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
   * the deltas, which can differ (see the 'done' event). '' when the model completed with
   * nothing visible — the caller may retry the turn.
   */
  text: string;
}

export class AssistantUnavailableError extends Error {
  constructor() {
    super('O assistente v2 não está ativo para esta conta.');
    this.name = 'AssistantUnavailableError';
  }
}

const UNAVAILABLE_MESSAGE = 'O assistente de IA está temporariamente indisponível. Tenta novamente em instantes.';

async function authHeaders(withJson: boolean): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Precisas de iniciar sessão para usar o assistente de IA.');
  return { Authorization: `Bearer ${token}`, ...(withJson ? { 'Content-Type': 'application/json' } : {}) };
}

function toConversation(raw: any): AssistantConversation {
  const messages = Array.isArray(raw?.messages) ? raw.messages : [];
  return {
    id: String(raw.id),
    title: typeof raw.title === 'string' ? raw.title : '',
    truncated: raw.truncated === true,
    messages: messages
      .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string')
      .map((m: any) => ({ id: String(m.id), role: m.role, content: m.content, createdAt: Number(m.createdAt) || 0 })),
  };
}

async function errorFromResponse(response: Response): Promise<Error> {
  const body = await response.json().catch(() => ({}));
  if (response.status === 404) return new AssistantUnavailableError();
  if (response.status === 429) {
    const limit = parseLimitFromBody(body);
    if (limit) return new AiLimitError(body.error || INSUFFICIENT_CREDITS_MESSAGE, limit);
    return new Error(body.error || 'Limite de mensagens de IA atingido. Tenta novamente em instantes.');
  }
  if (response.status === 401) return new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  return new Error(typeof body.error === 'string' && body.error ? body.error : UNAVAILABLE_MESSAGE);
}

/**
 * The account's journey conversation of one kind. The first read on the server copies the
 * conversation stored before v2 into it, so the page always shows the real history.
 */
export async function getJourneyConversation(
  kind: JourneyAssistant,
): Promise<{ available: false } | { available: true; conversation: AssistantConversation | null }> {
  const response = await fetch(`/api/ai/conversation?kind=${encodeURIComponent(kind)}`, {
    headers: await authHeaders(false),
  });
  if (response.status === 404) return { available: false };
  if (!response.ok) throw await errorFromResponse(response);
  const data = await response.json();
  if (data?.status !== 'ok') throw new Error(UNAVAILABLE_MESSAGE);
  return { available: true, conversation: data.conversation ? toConversation(data.conversation) : null };
}

export async function deleteAssistantConversation(id: string): Promise<void> {
  const response = await fetch('/api/ai/conversation/delete', {
    method: 'POST',
    headers: await authHeaders(true),
    body: JSON.stringify({ id }),
  });
  if (!response.ok && response.status !== 404) throw await errorFromResponse(response);
}

export interface DocumentReviewResult {
  status: 'approved' | 'rejected' | 'needs_correction';
  feedback: string;
  suggestions: string[];
  /** True only for a verdict the server recorded with its signature. */
  aiVerified: boolean;
  usage: AiUsageStatus | null;
}

/**
 * Asks the server to analyse one journey document from its stored file. The server records the
 * verdict itself; the page only displays what comes back.
 */
export async function reviewJourneyDocument(documentId: string, language: string): Promise<DocumentReviewResult> {
  const response = await fetch('/api/ai/document-review', {
    method: 'POST',
    headers: await authHeaders(true),
    body: JSON.stringify({ documentId, language }),
  });
  if (!response.ok) throw await errorFromResponse(response);
  const data = await response.json();
  return {
    status: data.status,
    feedback: typeof data.feedback === 'string' ? data.feedback : '',
    suggestions: Array.isArray(data.suggestions) ? data.suggestions.map(String) : [],
    aiVerified: data.aiVerified === true,
    usage: data.usage ?? null,
  };
}

// Same stall rule as streamChat(): no byte for this long (the response itself included) means
// the connection died. The server sends a keep-alive comment while the model is still working.
let streamIdleTimeoutMs = 20_000;
export function __setAssistantIdleTimeoutMsForTests(ms: number): void {
  streamIdleTimeoutMs = ms;
}

export interface AssistantTurnOptions {
  assistant: JourneyAssistant;
  message: string;
  language: string;
  signal?: AbortSignal;
  onToken: (token: string) => void;
  /** The ids the server gives this exchange, before the first token. */
  onStart?: (ids: AssistantTurnIds) => void;
  /** The usage snapshot: once after the reservation, once more after settling. */
  onUsage?: (usage: AiUsageStatus) => void;
  /** The panel chat (`discovery`) only: the proposals the server minted this turn, before the answer streams. */
  onProposals?: (proposals: AssistantProposal[]) => void;
  /** Interview simulation only: the persona and the mode the user picked. */
  interview?: { role: 'emigration_agent' | 'embassy_agent' | 'asylum_agent'; mode: 'interview' | 'doubts' };
  /** Interview simulation only: a journey document the candidate hands to the officer. */
  documentId?: string;
}

export async function streamAssistantTurn(options: AssistantTurnOptions): Promise<AssistantTurnResult> {
  const controller = new AbortController();
  let stalledByUs = false;
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const armIdleTimer = () => {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { stalledByUs = true; controller.abort(); }, streamIdleTimeoutMs);
  };
  armIdleTimer();

  try {
    const response = await fetch('/api/ai/turn', {
      method: 'POST',
      headers: await authHeaders(true),
      signal: controller.signal,
      body: JSON.stringify({
        assistant: options.assistant,
        message: options.message,
        language: options.language,
        ...(options.interview ? { role: options.interview.role, mode: options.interview.mode } : {}),
        ...(options.documentId ? { documentId: options.documentId } : {}),
        // The model has no notion of "today"; the server writes it into the prompt's state section.
        clientDateTime: new Date().toISOString(),
        clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    });
    if (!response.ok || !response.body) throw await errorFromResponse(response);

    const reservedUsage = decodeUsageHeader(response);
    if (reservedUsage) options.onUsage?.(reservedUsage);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let ids: AssistantTurnIds | null = null;
    let text = '';

    while (true) {
      const { done, value } = await reader.read();
      armIdleTimer();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';
      for (const raw of events) {
        const line = raw.trim();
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
              return { tool: item.tool, summary: item.summary, args: item.args && typeof item.args === 'object' ? item.args : {}, token: item.token, expiresAt: Number(item.expiresAt) || 0, ...(preview ? { preview } : {}) };
            }));
        } else if (event.type === 'delta' && typeof event.text === 'string') {
          text += event.text;
          options.onToken(event.text);
        } else if (event.type === 'done') {
          if (event.usage) options.onUsage?.(event.usage as AiUsageStatus);
          if (!ids) throw new Error(UNAVAILABLE_MESSAGE);
          // The server's final text wins when it sends one: it cut an answer that ran out of
          // room back to its last complete sentence, or removed context the model echoed.
          return { ...ids, text: typeof event.text === 'string' ? event.text : text };
        } else if (event.type === 'error') {
          if (event.code === 'empty' && ids) return { ...ids, text: '' };
          throw new Error(typeof event.message === 'string' && event.message ? event.message : UNAVAILABLE_MESSAGE);
        }
      }
    }
    throw new Error('A resposta foi interrompida. Tenta novamente.');
  } catch (error) {
    if (stalledByUs) throw new Error('O assistente demorou demasiado tempo a responder.');
    throw error;
  } finally {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
  }
}
