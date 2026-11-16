import { supabase } from './supabase';
import { TEXT_LIMITS } from './textSecurity';
import { fetchWithin } from './timeoutSignal';
import { getMyUsageStatus, type AiLimitType, type AiUsageStatus } from './aiUsageClient';
import { platformUrl } from './platform';

// The map lives beside the Panfilo prompts, which the Worker shares.
export { getAiLanguageName } from './panfiloDiscovery';

export interface GenerateParams {
  model?: string;
  contents: any;
  config?: any;
}

export interface GenerateResult {
  text?: string;
  error?: string;
  // Fresh session/week/advanced/credit snapshot after the answer was charged. Absent on errors.
  usage?: AiUsageStatus;
}

// Shown as a last-resort fallback if a 429 response somehow carries no structured `limit` body
// (e.g. a network proxy stripped it) — the real, precise message normally comes from the server
// via AiLimitError below.
export const INSUFFICIENT_CREDITS_MESSAGE =
  'Atingiste o limite de uso de IA do teu plano e não tens créditos suficientes. Vai a "Créditos de IA" para comprar mais ou mudar de plano.';

export interface AiLimitInfo {
  type: AiLimitType;
  resetsAt: string | null;
  planCode: string | null;
  planName: string | null;
  sessionLimit: number;
  weeklyLimit: number;
  weeklyAdvancedLimit: number;
  cost: number;
  balance: number;
}

/**
 * Thrown when consume_ai_usage refuses the call — the active plan's session/week/advanced
 * allowance AND the purchased credit wallet are both exhausted. Carries structured info (which
 * allowance, when it resets) so the UI can render the usage banner ("limit reached · resets at
 * 14:32") instead of just a toast string.
 */
export class AiLimitError extends Error {
  limit: AiLimitInfo;
  constructor(message: string, limit: AiLimitInfo) {
    super(message);
    this.name = 'AiLimitError';
    this.limit = limit;
  }
}

export function parseLimitFromBody(body: any): AiLimitInfo | null {
  const l = body?.limit;
  if (!l || typeof l !== 'object') return null;
  return {
    type: l.type,
    resetsAt: l.resetsAt ?? null,
    planCode: l.planCode ?? null,
    planName: l.planName ?? null,
    sessionLimit: Number(l.sessionLimit ?? 0),
    weeklyLimit: Number(l.weeklyLimit ?? 0),
    weeklyAdvancedLimit: Number(l.weeklyAdvancedLimit ?? 0),
    cost: Number(l.cost ?? 0),
    balance: Number(l.balance ?? 0),
  };
}

// The streaming /api/chat route can't carry a JSON body, so the usage snapshot rides along as a
// base64(encodeURIComponent(JSON)) response header instead (mirrors worker/index.ts's
// encodeUsageStatusHeader). Malformed/missing header just means no banner update this turn.
export function decodeUsageHeader(response: Response): AiUsageStatus | null {
  const raw = response.headers.get('X-AI-Usage-Status');
  if (!raw) return null;
  try {
    return JSON.parse(decodeURIComponent(atob(raw))) as AiUsageStatus;
  } catch {
    return null;
  }
}

const GENERATE_FAILED_MESSAGE = 'Erro na resposta do servidor de IA.';
// The server reads the answer as it is written, within an 80 s deadline for all its models
// (worker/ai/generationStream.ts): past this the connection is dead.
const GENERATE_TIMEOUT_MS = 90_000;

// Single entry point for the authenticated generation endpoint (POST /api/generate).
// Used for vision-dependent calls (document/photo image analysis) and for the
// rarer, high-value one-shot generations where the stronger model is worth the
// cost; casual conversation goes through streamChat() below instead. Attaches the
// current Supabase access token so the server can authenticate the user and
// enforce per-user rate limits.
export async function generateAI(params: GenerateParams): Promise<GenerateResult> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;

  if (!token) {
    throw new Error('Precisas de iniciar sessão para usar o assistente de IA.');
  }

  const response = await fetchWithin('/api/generate', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  }, GENERATE_TIMEOUT_MS, () => new Error(GENERATE_FAILED_MESSAGE));

  if (response.status === 429) {
    const info = await response.json().catch(() => ({}));
    const limit = parseLimitFromBody(info);
    if (limit) throw new AiLimitError(info.error || INSUFFICIENT_CREDITS_MESSAGE, limit);
    const secs = info?.retry_after ? ` (${info.retry_after}s)` : '';
    throw new Error(`Limite de pedidos de IA atingido. Tenta novamente em instantes${secs}.`);
  }

  if (response.status === 401) {
    throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  }

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || GENERATE_FAILED_MESSAGE);
  }

  return await response.json();
}

// --- Journey chat proxy (POST /api/chat) ---
// The older callers (discovery and interview when the v2 turn is off). The server
// answers with the same chain as /api/ai/turn.

export interface ChatMessage {
  /** Client-generated (crypto.randomUUID()) — absent on older cached/saved
   *  messages from before per-message starring existed. */
  id?: string;
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequestOptions {
  /** Overrides the backend's default platform-assistant system prompt for this call. */
  system?: string;
  temperature?: number;
  maxTokens?: number;
  /** Keeps simple conversational turns from spending seconds on hidden reasoning. */
  reasoningEffort?: 'low' | 'medium' | 'high';
  signal?: AbortSignal;
  /** Called with the fresh usage snapshot as soon as the stream starts, if the server sent one. */
  onUsage?: (usage: AiUsageStatus) => void;
}

export const AI_CHAT_POLICY = Object.freeze({
  maxHistoryMessages: 12,
  maxMessageCharacters: 2400,
  maxTotalCharacters: 18000,
  // The server's own limit (it used to cut at 8,000 while this said 18,000).
  maxSystemCharacters: TEXT_LIMITS.aiSystem,
  maxOutputTokens: 2048,
});

export function prepareChatMessages(messages: ChatMessage[]): ChatMessage[] {
  const prepared: ChatMessage[] = [];
  let remaining = AI_CHAT_POLICY.maxTotalCharacters;

  for (const message of messages.slice(-AI_CHAT_POLICY.maxHistoryMessages).reverse()) {
    if (message?.role !== 'user' && message?.role !== 'assistant') continue;
    if (typeof message.content !== 'string') continue;
    const content = message.content.trim().slice(
      0,
      Math.min(AI_CHAT_POLICY.maxMessageCharacters, remaining),
    );
    if (!content) continue;
    prepared.push({ role: message.role, content });
    remaining -= content.length;
    if (remaining <= 0) break;
  }

  return prepared.reverse();
}

async function chatAuthHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error('Precisas de iniciar sessão para usar o assistente de IA.');
  }
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
}

async function throwChatError(response: Response): Promise<never> {
  if (response.status === 429) {
    const info = await response.json().catch(() => ({}));
    const limit = parseLimitFromBody(info);
    if (limit) throw new AiLimitError(info.error || INSUFFICIENT_CREDITS_MESSAGE, limit);
    const mins = info?.retry_after ? ` (${Math.max(1, Math.round(info.retry_after / 60))} min)` : '';
    throw new Error(`Limite de mensagens de IA atingido. Tenta novamente em instantes${mins}.`);
  }
  if (response.status === 401) {
    throw new Error('Sessão inválida ou expirada. Inicia sessão novamente.');
  }
  const errData = await response.json().catch(() => ({}));
  throw new Error(errData.error || 'O assistente de IA está temporariamente indisponível. Tenta novamente em instantes.');
}

// Streaming multi-turn chat. Calls onToken as each chunk of text streams in
// from the model, and resolves with the full assembled response text.
// No byte for this long (initial response included) means the connection has stalled —
// a slow-but-alive stream keeps producing SSE chunks well within this window even on the
// slowest real responses observed (~30s total, split across many small chunks). Without
// this, a stalled fetch/reader hangs forever: aiRequestCoordinator only releases its lock
// when this promise settles, so one stuck connection would freeze the entire chat until
// the page is reloaded.
let streamIdleTimeoutMs = 20_000;
// Test-only escape hatch: lets tests use a short real timeout instead of fighting
// fake-timer/native-fetch interaction, which is unreliable for this kind of stream test.
// A direct `export let` can't be reassigned from an importing module under ESM live-binding
// rules, hence the setter.
export function __setStreamIdleTimeoutMsForTests(ms: number): void {
  streamIdleTimeoutMs = ms;
}

export async function streamChat(
  messages: ChatMessage[],
  onToken: (token: string) => void,
  options: ChatRequestOptions = {}
): Promise<string> {
  const preparedMessages = prepareChatMessages(messages);
  if (preparedMessages.length === 0) {
    throw new Error('A conversa nao contem uma mensagem valida.');
  }

  // Owns the actual fetch/reader lifecycle. Chained to the caller's signal (explicit
  // cancellation still works) and re-armed on every byte received, so only a genuine
  // stall — not a merely slow response — trips it. `stalledByUs` distinguishes our own
  // timeout abort from the caller's own cancellation: both surface as an AbortError from
  // fetch/reader, but callers (see MyJourneyPage) treat a caller-initiated AbortError as
  // silent cancellation — a real stall must not be swallowed the same way.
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
    const headers = await chatAuthHeaders();
    const response = await fetch(platformUrl('/api/chat'), {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        messages: preparedMessages,
        system: typeof options.system === 'string'
          ? options.system.slice(0, AI_CHAT_POLICY.maxSystemCharacters)
          : undefined,
        stream: true,
        temperature: options.temperature,
        max_tokens: Math.max(
          1,
          Math.min(
            options.maxTokens ?? AI_CHAT_POLICY.maxOutputTokens,
            AI_CHAT_POLICY.maxOutputTokens,
          ),
        ),
        reasoning_effort: options.reasoningEffort,
        // The model has no built-in notion of "today" — the server appends this
        // to the system prompt so relative dates (today, in 3 weeks, a deadline)
        // resolve against the user's own clock instead of training-data guesses.
        clientDateTime: new Date().toISOString(),
        clientTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    });

    if (!response.ok || !response.body) await throwChatError(response);

    if (options.onUsage) {
      const usage = decodeUsageHeader(response);
      if (usage) options.onUsage(usage);
    }

    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let full = '';
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      armIdleTimer();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload);
          const token = parsed.choices?.[0]?.delta?.content ?? '';
          if (token) {
            full += token;
            onToken(token);
          }
        } catch {
          // Ignore partial/malformed SSE chunks — they complete on the next read.
        }
      }
    }

    // The header is the hold. The stream has now closed, which is after the charge,
    // so the banner can show what this answer actually used.
    if (options.onUsage) {
      const settled = await getMyUsageStatus().catch(() => null);
      if (settled) options.onUsage(settled);
    }

    return full;
  } catch (error) {
    // A stall we triggered must surface as a real, retryable failure — not be treated
    // like the caller's own intentional cancellation (which callers key off err.name ===
    // 'AbortError' to mean "ignore this, nothing went wrong").
    if (stalledByUs) throw new Error('O assistente demorou demasiado tempo a responder.');
    throw error;
  } finally {
    if (idleTimer !== undefined) clearTimeout(idleTimer);
  }
}
