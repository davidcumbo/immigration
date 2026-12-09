import {
  DISCOVERY_PROMPT_VERSION,
  buildDiscoveryFastSystemPrompt,
  getDiscoveryOpening,
} from "../../src/lib/panfiloDiscovery";
import { selectBrainInstructions, type BrainInstruction } from "../../src/lib/panfiloBrain";
import {
  EMPTY_PLATFORM_FINDING,
  allowedPlatformLinks,
  keepKnownPlatformLinks,
  knownItemTitles,
  linkNamedItems,
  type PlatformFinding,
} from "../../src/lib/panfiloPlatform";
import { ensureUsefulCvAnswer, stripCvLoadingNarration } from "../../src/lib/panfiloCvProtocol";
import { finalizeAssistantText, stripInternalContext } from "../../src/lib/panfiloText";
import { isPanfiloUpdateMessage } from "../../src/lib/panfiloUpdates";
import {
  INTERVIEW_PROMPT_VERSION,
  buildInterviewDocumentPrompt,
  buildInterviewSystemPrompt,
  getInterviewOpening,
  interviewTranscript,
  type InterviewMode,
  type InterviewRole,
} from "../../src/lib/panfiloInterview";
import type { TurnHistoryMessage, TurnStartResult } from "./assistant";
import { answerWhenEmpty, repeatedSimpleAnswer } from "./repeatMemory";
import { sniffReviewMimeType, toBase64, type ReviewDocumentRow, type VisionCall } from "./documentReview";
import type { DiscoveryState, LegacyMessage } from "./journeyContext";
import { AI_SERVER_SAFETY_RULES, withServerSafetyRules } from "./safety";
import {
  AI_FEATURE,
  type BeginTurnInput,
  type BeginTurnResult,
  type ReleaseTurnResult,
  type SettleTurnInput,
  type SettleTurnResult,
  type TurnLimit,
} from "./usage";
import { isUuid } from "./validation";

/**
 * One v2 turn of a journey Panfilo.ai chat, end to end (POST /api/ai/turn).
 *
 * The browser sends only the new message. Everything else is the server's: the history comes
 * from the user's Durable Object, the prompt is built here from data read as the user, and the
 * money is reserved before the model runs and settled from the provider's own token counts.
 *
 * runAssistantTurn() is the part every assistant shares:
 *   1. object: take the per-user lock, read the conversation (importing the pre-v2 history
 *      first, once) — or, when this very question was already answered (the browser gave up
 *      before the answer reached it, and retried with the same question id), send that answer
 *      again: no model, no money
 *   2. plan.prepare(): the assistant's own prompt, reservation and model call
 *   3. Postgres: reserve the most this turn can cost (plan first, then credits)
 *   4. stream our own small SSE protocol to the browser, from the moment the money is reserved:
 *        {"type":"start",conversationId,userMessageId,assistantMessageId}
 *        ": keep-alive"                       (at least every few seconds, for the whole turn)
 *        {"type":"proposals",items}           (the panel's tool proposals, before the answer)
 *        {"type":"delta","text":…}            (one per content chunk)
 *        {"type":"done",…ids,usage}           (after storing)
 *        {"type":"error","code":"upstream"|"timeout"|"empty"|"interrupted",message}
 *      The model is called INSIDE the stream: the browser hears from the server at once and
 *      all along, whatever the tool rounds and the provider chain take.
 *   5. store the question with the answer in one write and settle; or, when there is no
 *      answer, give the money back (a turn cut after some text pays for what was produced, and
 *      the tool rounds that already ran are paid for on every way out), release the lock and
 *      store nothing, so a retry never duplicates the question.
 *
 * NOTHING IS LEFT HELD. The lock is renewed while the turn runs and released on every way out;
 * a turn whose Worker died loses it within TURN_LOCK_TTL_MS. The credit hold is recorded with
 * the lock, so the member's next turn gives back a hold a dead turn never settled.
 *
 * If the browser goes away (tab closed, app backgrounded, connection stall), the model call is
 * NOT cancelled: the turn finishes in the background under waitUntil, settles what it spent, and
 * stores the answer. A retry of the same question id gets that stored answer back. Only a lost
 * lock (another turn took over) or a provider timeout cancels the call.
 *
 * The plans: discoveryPlan() (the journey's "organise my idea" chat) and interviewPlan() (the
 * interview simulation, including the turn where the candidate hands the officer a document,
 * which the server reads from private storage itself).
 */

/**
 * How long a turn's lock outlives its last renewal. A running turn renews it every
 * TURN_LOCK_RENEW_MS, so a long answer keeps it; a turn whose Worker died loses it within this,
 * so the member's next message waits seconds — it used to be refused for two minutes.
 */
export const TURN_LOCK_TTL_MS = 30_000;
const TURN_LOCK_RENEW_MS = 10_000;
/**
 * The longest a turn waits for its answer to START: the tool rounds, the provider chain with its
 * fallbacks, a document read by the vision model. The browser hears a keep-alive all along; past
 * this no provider is coming back in a time anyone waits, so the turn ends and gives the money back.
 */
export const ANSWER_START_DEADLINE_MS = 90_000;
/** The most the steps before the stream (the turn's prompt and context) may take before it is refused with a 503. */
const PREPARE_DEADLINE_MS = 15_000;
/** How long `done` waits for the settlement's usage figures before going without them (settling goes on). */
const SETTLE_WAIT_MS = 5_000;
/** A provider that sends nothing for this long in the middle of an answer has stalled: the turn ends as interrupted. */
export const UPSTREAM_IDLE_MS = 20_000;
/**
 * A browser that has not taken a byte for this long is gone, even if its connection was never
 * closed (a phone that changed networks leaves it half-open): its own stall timer gave up at 20 s.
 * Without this, a write would wait forever — and the turn, renewing its lock, with it.
 */
export const CLIENT_STALL_MS = 30_000;
/**
 * The most one answer may produce, hidden reasoning included. At 1536 the reasoning model spent
 * the whole budget thinking on half the turns and the visible answer was cut mid-sentence (or
 * never started); the journey model reasons briefly, and this leaves room for a long answer.
 */
export const TURN_MAX_OUTPUT_TOKENS = 4096;
const VISION_MAX_OUTPUT_TOKENS = 4096;
/** The newest messages a discovery turn reads; the model itself sees fewer (boundHistory). */
export const DISCOVERY_HISTORY_LIMIT = 200;
/**
 * And the first ones, when a long conversation pushed them out of that window: the one-time
 * understanding check happens there, and without it Panfilo would start the check again.
 */
export const DISCOVERY_HEAD_LIMIT = 20;
const INTERVIEW_HISTORY_LIMIT = 20;
/** The reservation over-estimates the prompt; the settlement estimate (when the provider sent no usage) does not. */
const RESERVE_CHARS_PER_TOKEN = 3;
export const SETTLE_CHARS_PER_TOKEN = 4;
/** What an image or a short PDF adds to the prompt, for the reservation only. */
const FILE_TOKEN_ALLOWANCE = 4000;
/**
 * Only visible text is forwarded, so while tools run, a provider is waited for or GLM reasons
 * silently, the browser would see no bytes and its stall timer (20 s) could fire. A comment line
 * whenever nothing was written for this long keeps the connection alive for the whole turn; a
 * provider that went silent mid-answer is ended by the server (UPSTREAM_IDLE_MS), not the browser.
 */
const KEEPALIVE_INTERVAL_MS = 5_000;

export const MESSAGES = Object.freeze({
  unavailable: "O assistente de IA está temporariamente indisponível.",
  upstream: "O assistente de IA está temporariamente indisponível. Tenta novamente em instantes.",
  busy: "Já há uma resposta a ser escrita. Espera que termine e tenta de novo.",
  invalid: "Mensagem inválida.",
  session: "Sessão inválida ou expirada.",
  interrupted: "A resposta foi interrompida. Tenta novamente.",
  empty: "Sem resposta válida do assistente.",
  documentNotFound: "Documento não encontrado.",
  documentNoFile: "Este documento ainda não tem ficheiro. Faz o upload na aba Documentos.",
  documentTooLarge: "O ficheiro é demasiado grande para o oficial analisar (máximo 8 MB).",
  documentUnsupported: "Este tipo de ficheiro não pode ser analisado. Usa uma foto (JPG, PNG, WEBP, HEIC) ou um PDF.",
});

export type TurnAssistantId = "discovery" | "interview";

export function isTurnAssistant(value: unknown): value is TurnAssistantId {
  return value === "discovery" || value === "interview";
}

export interface ModelMessage {
  role: string;
  content: string;
}

export interface TurnModelCall {
  upstream: Response | null;
  stage: string;
  /** The model that actually answered (a fallback may replace the reserved one). */
  modelId: string;
  /**
   * Events the browser must see before the first delta (the dashboard assistant's proposals
   * awaiting confirmation). Sent as they are, right after "start".
   */
  events?: ReadonlyArray<Record<string, unknown>>;
  /** Events that only exist once the answer has streamed (proposals of tools asked for after its text). */
  lateEvents?: () => ReadonlyArray<Record<string, unknown>>;
  /** Tokens already spent before the streamed answer (the tool rounds), settled with it. */
  extraUsage?: { inputTokens: number; outputTokens: number } | null;
}

export type AssistantObjectCall = (
  op: string,
  init?: { method?: "GET" | "POST"; params?: Record<string, string>; body?: unknown },
) => Promise<Response>;

export interface PreparedTurn {
  promptVersion: string;
  reservation: BeginTurnInput;
  /** Characters the model reads — the settlement estimate when the provider reports no usage. */
  promptChars: number;
  /** `signal`: cancels only on a lost lock or answer-start timeout — not when the member leaves. */
  call: (signal?: AbortSignal) => Promise<TurnModelCall>;
  /** Stored with the user's message (e.g. the document a candidate handed over). */
  attachments?: unknown[];
  /**
   * Runs once the turn is paid for and the model is about to read the prompt — e.g. recording
   * which brain instructions it carried, so a refused or failed turn is never counted.
   */
  onReserved?: () => void;
  /**
   * The answer as stored and shown, from the text the model wrote — e.g. every internal link it
   * may not keep turned back into words (panfiloPlatform.ts keepKnownPlatformLinks).
   */
  finalize?: (text: string) => string;
  /** What the tools answered in this turn, in short, stored with the answer for the turns that follow (null: nothing). */
  toolNotes?: () => string | null;
  /** Confirmation cards minted in this turn — stored with the answer so a reload or a retry can redraw them. */
  proposals?: () => ReadonlyArray<{
    tool: string;
    summary: string;
    args: Record<string, unknown>;
    token: string;
    expiresAt: number;
    target?: string;
    preview?: unknown;
  }> | null;
}

export interface TurnPlan {
  /** For the logs: a journey chat, or Panfilo.ai for business (worker/business/panfilo/turn.ts). */
  assistant: TurnAssistantId | "business";
  /** Conversation kind in the object; every journey chat keeps one conversation of its kind. */
  kind: string;
  /** The assistant's first message when the conversation has to be created. */
  opening: string;
  historyLimit: number;
  /** Also read the conversation's first messages that fall outside `historyLimit` (see assistant.ts). */
  headLimit?: number;
  /** The pre-v2 history for the one-time import; null when it could not be read completely. */
  loadLegacy: () => Promise<LegacyMessage[] | null>;
  /** `head`: the conversation's first messages that are not in `history` (usually none). */
  prepare: (history: TurnHistoryMessage[], message: string, head: TurnHistoryMessage[]) => Promise<PreparedTurn | Response>;
}

export interface TurnDeps {
  assistant: AssistantObjectCall;
  usage: {
    begin: (input: BeginTurnInput) => Promise<BeginTurnResult>;
    settle: (input: SettleTurnInput) => Promise<SettleTurnResult>;
    release: (reservationId: string, reason: string) => Promise<ReleaseTurnResult>;
  };
  limitResponse: (limit: TurnLimit) => Response;
  /** `code`: what the browser acts on, beside the message it shows (e.g. "busy": wait and retry). */
  error: (status: number, message: string, headers?: Record<string, string>, code?: string) => Response;
  sseHeaders: Record<string, string>;
  complianceMessage: string;
  waitUntil: (promise: Promise<unknown>) => void;
}

/**
 * The text-model side every plan shares (the provider chain lives in worker/index.ts). Journey
 * chats always use the journey model: the old "fast" tier (a 3B model) answered short turns
 * and broke the conversation, so there is no tier choice here any more.
 */
export interface TextModelDeps {
  /** The model the reservation is priced for (the chain's first choice). */
  modelId: string;
  callModel: (input: { conversation: ModelMessage[]; maxTokens: number; temperature?: number; signal?: AbortSignal }) => Promise<TurnModelCall>;
  /** The chat route's own history budget (message count, per-message and total characters). */
  boundHistory: (messages: TurnHistoryMessage[]) => TurnHistoryMessage[];
  error: (status: number, message: string) => Response;
}

interface ProviderUsage {
  inputTokens: number;
  outputTokens: number;
}

/**
 * Token counts from a chat-completions usage object. Providers disagree on whether hidden
 * reasoning tokens are inside completion_tokens; when total_tokens says there were more, the
 * difference is billed as output too.
 */
export function readProviderUsage(raw: unknown): ProviderUsage | null {
  if (!raw || typeof raw !== "object") return null;
  const usage = raw as Record<string, unknown>;
  const prompt = Number(usage.prompt_tokens);
  const completion = Number(usage.completion_tokens);
  if (!Number.isFinite(prompt) || prompt < 0 || !Number.isFinite(completion) || completion < 0) return null;
  const total = Number(usage.total_tokens);
  const output = Number.isFinite(total) && total > prompt + completion ? total - prompt : completion;
  return { inputTokens: Math.trunc(prompt), outputTokens: Math.trunc(output) };
}

/** One read of a stream, or "idle" when nothing came for `idleMs`. */
export async function readOrIdle(reader: ReadableStreamDefaultReader<Uint8Array>, idleMs: number): Promise<ReadableStreamReadResult<Uint8Array> | "idle"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<"idle">((resolve) => { timer = setTimeout(() => resolve("idle"), idleMs); }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Reads the provider's chat-completions SSE: hands every content delta to `onDelta`, keeps
 * the last usage object and finish reason seen, calls `onActivity` for every chunk the provider
 * sends, and `onWorking(true)` when tools start running after the text so far, `onWorking(false)`
 * when they ran and nothing more follows (toolStream.ts). `ended` is
 * false when the stream broke, was cancelled, or went silent for `idleMs` (a stalled provider —
 * nothing bounded that before); `finishReason` "length" means the provider stopped because the
 * answer ran out of room.
 */
export async function readUpstream(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  onDelta: (text: string) => Promise<void>,
  cancelled: () => boolean,
  hooks: { onActivity?: () => Promise<void>; onWorking?: (active: boolean) => Promise<void>; idleMs?: number } = {},
): Promise<{ text: string; usage: ProviderUsage | null; ended: boolean; finishReason: string | null }> {
  const idleMs = hooks.idleMs ?? UPSTREAM_IDLE_MS;
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  let usage: ProviderUsage | null = null;
  let finishReason: string | null = null;

  const consume = async (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) return;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let parsed: any;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return;
    }
    if (typeof parsed?.working === "boolean") await hooks.onWorking?.(parsed.working);
    const choice = parsed?.choices?.[0];
    // A provider may send whole `message` objects instead of `delta`s; toolStream.ts reads both too.
    const delta = (choice?.delta ?? choice?.message)?.content;
    if (typeof delta === "string" && delta !== "") {
      text += delta;
      await onDelta(delta);
    }
    const reason = choice?.finish_reason;
    if (typeof reason === "string" && reason) finishReason = reason;
    usage = readProviderUsage(parsed?.usage) ?? usage;
  };

  try {
    while (true) {
      const next = await readOrIdle(reader, idleMs);
      if (next === "idle") {
        await reader.cancel().catch(() => {});
        return { text, usage, ended: false, finishReason };
      }
      const { done, value } = next;
      if (done) break;
      await hooks.onActivity?.();
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) await consume(line);
    }
    buffer += decoder.decode();
    if (buffer) await consume(buffer);
    return { text, usage, ended: !cancelled(), finishReason };
  } catch {
    return { text, usage, ended: false, finishReason };
  }
}

/** A one-shot answer (the vision model) in the same SSE shape a streaming provider sends. */
export function syntheticUpstream(text: string, usage: ProviderUsage | null): Response {
  const events = [`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`];
  if (usage) {
    events.push(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: usage.inputTokens, completion_tokens: usage.outputTokens } })}\n\n`);
  }
  events.push("data: [DONE]\n\n");
  return new Response(events.join(""), { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

/**
 * Copies the conversation the page stored before v2 into the user's object, once. False when
 * the old history could not be read completely — then nothing is marked as imported.
 */
export async function ensureLegacyImported(
  kind: string,
  loadLegacy: () => Promise<LegacyMessage[] | null>,
  assistant: AssistantObjectCall,
): Promise<boolean> {
  const messages = await loadLegacy();
  if (!messages) return false;
  try {
    const response = await assistant("/conversation/import", { method: "POST", body: { kind, messages } });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Starts the turn in the member's object. Beginning is idempotent for one turn id (a lock it
 * already holds is simply taken again), so an attempt whose answer was lost is tried once more.
 */
async function startInObject(deps: TurnDeps, plan: TurnPlan, turnId: string, userMessageId: string): Promise<TurnStartResult | null> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await deps.assistant("/turn/begin", {
        method: "POST",
        body: {
          kind: plan.kind,
          turnId,
          ttlMs: TURN_LOCK_TTL_MS,
          historyLimit: plan.historyLimit,
          ...(plan.headLimit ? { headLimit: plan.headLimit } : {}),
          opening: plan.opening,
          legacy: true,
          userMessageId,
        },
      });
      if (response.status === 200 || response.status === 409) return (await response.json()) as TurnStartResult;
    } catch {
      // The object did not answer: tried once more.
    }
  }
  return null;
}

async function abortInObject(deps: TurnDeps, turnId: string): Promise<void> {
  try {
    await deps.assistant("/turn/abort", { method: "POST", body: { turnId } });
  } catch {
    // The lock expires on its own after TURN_LOCK_TTL_MS.
  }
}

async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Best effort; a provider error body is never read or logged.
  }
}

/** A timer as a promise, and the way to stop it. */
function wait(ms: number): { done: Promise<void>; clear: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const done = new Promise<void>((resolve) => { timer = setTimeout(resolve, ms); });
  return { done, clear: () => { if (timer !== undefined) clearTimeout(timer); } };
}

/** The question's id: the browser's own when it sent one (it reuses it on every retry), else a new one. */
function questionId(clientMessageId: string | null): string {
  return isUuid(clientMessageId) ? clientMessageId.toLowerCase() : crypto.randomUUID();
}

/**
 * The turn's lock from /turn/begin on: renewed every TURN_LOCK_RENEW_MS while the turn runs, and
 * released exactly once. The object only ever EXTENDS a lock this turn still holds (/turn/renew),
 * so a renewal still in flight when the turn ends can never take the lock back.
 *
 * `onLost`: the object answered that this turn no longer holds the lock (renewals missed for the
 * whole TTL, and another turn took it — and with it this turn's hold, as an orphan). The turn must
 * stop: two answers would run at once and this one would be free. A renewal that did not answer
 * proves nothing (it may still have landed) and is not a loss.
 */
function heldLock(deps: TurnDeps, turnId: string, onLost: () => void): { stop: () => void; release: () => Promise<void> } {
  let ended = false;
  const timer = setInterval(() => {
    void deps.assistant("/turn/renew", { method: "POST", body: { turnId, ttlMs: TURN_LOCK_TTL_MS } })
      .then(async (response) => {
        if (ended || !response.ok) return;
        const reply = await response.json<{ renewed?: unknown }>().catch(() => null);
        if (!ended && reply?.renewed === false) onLost();
      })
      .catch(() => null);
  }, TURN_LOCK_RENEW_MS);
  let released: Promise<void> | null = null;
  return {
    // No more renewals: the exchange is about to be stored, which releases the lock in the same write.
    stop: () => {
      ended = true;
      clearInterval(timer);
    },
    // Ends the turn with nothing stored and frees the lock — once, however often it is asked.
    release: () => {
      ended = true;
      clearInterval(timer);
      released = released ?? abortInObject(deps, turnId);
      return released;
    },
  };
}

/**
 * The answer a retried question already has — the browser gave up while the turn finished and
 * stored it — sent again exactly as stored. No model, no money, no lock.
 */
function replayAnswer(stored: Extract<TurnStartResult, { status: "answered" }>, deps: TurnDeps): Response {
  const ids = { conversationId: stored.conversationId, userMessageId: stored.userMessageId, assistantMessageId: stored.assistantMessageId };
  const events: Record<string, unknown>[] = [{ type: "start", ...ids }];
  // Cards minted with the original answer travel with the replay — a phone that gave up mid-stream
  // must still see the form to confirm, not only the words that mentioned it.
  if (stored.proposals && stored.proposals.length > 0) events.push({ type: "proposals", items: stored.proposals });
  events.push({ type: "delta", text: stored.content }, { type: "done", ...ids, replayed: true });
  return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), { headers: deps.sseHeaders });
}

/** How long a new turn waits for an orphaned hold to be given back before reserving its own. */
const ORPHAN_RELEASE_WAIT_MS = 3_000;

/**
 * Gives back a credit hold an earlier turn left open (its Worker died before settling it) before
 * this turn reserves — so it never counts against the member's limits, nor expires into a charge.
 */
async function returnOrphan(deps: TurnDeps, reservationId: string): Promise<void> {
  const releasing = deps.usage.release(reservationId, "Turno anterior sem resposta").then(() => undefined, () => undefined);
  deps.waitUntil(releasing);
  const limit = wait(ORPHAN_RELEASE_WAIT_MS);
  await Promise.race([releasing, limit.done]);
  limit.clear();
}

/**
 * How long a turn the member left, or whose answer never started, waits for its cancelled call to
 * wind down and say what its tool rounds spent. The call stops at the cancellation (no further round
 * or tool is waited for); one that does not within this is not waited for, and the hold goes back.
 */
export const ABANDONED_CALL_WAIT_MS = 3_000;

/**
 * What a call's tool rounds spent before its answer (TurnModelCall.extraUsage), or null when they
 * spent nothing. Those rounds ran for the member, so they are paid for on every way out of the turn —
 * otherwise leaving the page once they ran would make them free.
 */
function roundsSpent(call: TurnModelCall | null): ProviderUsage | null {
  const extra = call?.extraUsage;
  if (!extra) return null;
  const count = (value: number) => (Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0);
  const usage = { inputTokens: count(extra.inputTokens), outputTokens: count(extra.outputTokens) };
  return usage.inputTokens > 0 || usage.outputTokens > 0 ? usage : null;
}

/** A cancelled call once it has wound down — or null if it has not within ABANDONED_CALL_WAIT_MS. */
async function abandonedCall(call: Promise<TurnModelCall>): Promise<TurnModelCall | null> {
  const limit = wait(ABANDONED_CALL_WAIT_MS);
  try {
    return await Promise.race([call.catch(() => null), limit.done.then(() => null)]);
  } finally {
    limit.clear();
  }
}

/**
 * Waits for the model call until the answer can start. Stops waiting — and cancels the call — when
 * the lock is lost ("gone") or nothing came by ANSWER_START_DEADLINE_MS ("timeout"); a call that
 * still answers after that is never read (only what its tool rounds spent, abandonedCall). The
 * member closing the tab does not abort `cancel` — the turn finishes in the background.
 */
async function untilAnswerStarts(call: Promise<TurnModelCall>, cancel: AbortController, modelId: string): Promise<TurnModelCall | "gone" | "timeout"> {
  const deadline = wait(ANSWER_START_DEADLINE_MS);
  const gone = new Promise<"gone">((resolve) => {
    if (cancel.signal.aborted) resolve("gone");
    else cancel.signal.addEventListener("abort", () => resolve("gone"), { once: true });
  });
  const answer = call.catch((): TurnModelCall => ({ upstream: null, stage: "exception", modelId }));
  try {
    const outcome = await Promise.race([answer, gone, deadline.done.then(() => "timeout" as const)]);
    if (outcome === "gone" || outcome === "timeout") {
      cancel.abort();
      void answer.then((abandoned) => (abandoned.upstream ? discard(abandoned.upstream) : undefined));
    }
    return outcome;
  } finally {
    deadline.clear();
  }
}

/** Stores the question with its answer, which also releases the lock (idempotent by the question's id: tried twice). */
async function storeExchange(deps: TurnDeps, body: Record<string, unknown>): Promise<boolean> {
  let status = 0;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await deps.assistant("/turn/finish", { method: "POST", body });
      if (response.ok) return true;
      status = response.status;
    } catch {
      status = 0;
    }
  }
  console.error(JSON.stringify({ event: "ai_turn_store_failed", status }));
  return false;
}

function reservationError(result: Exclude<BeginTurnResult, { ok: true }>, deps: TurnDeps): Response {
  switch (result.kind) {
    case "limit":
      return deps.limitResponse(result.limit);
    case "compliance":
      return deps.error(423, deps.complianceMessage);
    case "auth":
      return deps.error(401, MESSAGES.session);
    default:
      // "invalid" here means a misconfiguration (model unpriced or inactive), not the user's fault.
      console.error(JSON.stringify({ event: "ai_turn_reservation_refused", kind: result.kind }));
      return deps.error(503, MESSAGES.unavailable);
  }
}

/**
 * `clientMessageId`: the browser's id for the question, reused on every retry of it — the question
 * is stored under it, and a retry of a question already answered gets that answer back.
 * `storeMessage`: what is written into chat history when it must differ from the model message
 * (CV-for-job: model sees `/jobs/{uuid}`, the member's bubble stays title-only).
 */
export async function runAssistantTurn(
  message: string,
  plan: TurnPlan,
  deps: TurnDeps,
  clientMessageId: string | null = null,
  options?: { storeMessage?: string },
): Promise<Response> {
  const turnId = crypto.randomUUID();
  const userMessageId = questionId(clientMessageId);
  const storeContent = typeof options?.storeMessage === "string" && options.storeMessage.trim()
    ? options.storeMessage
    : message;

  // 1. The lock and the history (after a one-time import of the pre-v2 conversation) — or the
  //    stored answer, when a retry finds this question already answered.
  let start = await startInObject(deps, plan, turnId, userMessageId);
  if (start?.status === "needs_import") {
    start = (await ensureLegacyImported(plan.kind, plan.loadLegacy, deps.assistant)) ? await startInObject(deps, plan, turnId, userMessageId) : null;
  }
  if (!start || start.status === "needs_import") {
    // An attempt whose answer was lost may still have taken the lock: let it go now, rather than
    // leave the member refused as busy until it lapses.
    if (!start) deps.waitUntil(abortInObject(deps, turnId));
    return deps.error(503, MESSAGES.unavailable);
  }
  if (start.status === "busy") {
    return deps.error(409, MESSAGES.busy, { "Retry-After": String(Math.max(1, Math.ceil(start.retryAfterMs / 1000))) }, "busy");
  }
  if (start.status === "answered") return replayAnswer(start, deps);

  // The lock is held from here on: renewed while the turn runs, released on every way out — and
  // the answer stops if the object ever says it is no longer this turn's.
  const lockLost = new AbortController();
  const lock = heldLock(deps, turnId, () => lockLost.abort());
  const releaseLock = () => deps.waitUntil(lock.release());
  const conversationId = start.conversationId;
  const repeated = plan.kind === "discovery" || plan.kind.startsWith("biz_")
    ? repeatedSimpleAnswer(start.history, message)
    : null;
  if (repeated) {
    releaseLock();
    const ids = { conversationId, userMessageId, assistantMessageId: crypto.randomUUID() };
    const events = [{ type: "start", ...ids }, { type: "delta", text: repeated }, { type: "done", ...ids, replayed: true }];
    return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), { headers: deps.sseHeaders });
  }
  if (start.orphanReservationId) await returnOrphan(deps, start.orphanReservationId);

  // 2. The assistant's own prompt, reservation and model call — refused rather than left to run
  //    on while the browser waits for the stream to open.
  const prepareDeadline = wait(PREPARE_DEADLINE_MS);
  let prepared: PreparedTurn | Response;
  try {
    prepared = await Promise.race([
      plan.prepare(start.history, message, start.head ?? []),
      prepareDeadline.done.then(() => deps.error(503, MESSAGES.unavailable)),
    ]);
  } catch {
    prepared = deps.error(503, MESSAGES.unavailable);
  } finally {
    prepareDeadline.clear();
  }
  if (prepared instanceof Response) {
    releaseLock();
    return prepared;
  }

  // 3. Reserve the most this turn can cost — and keep the hold with the lock, so the member's next
  //    turn gives it back if this one dies before settling. Reserving and recording are ONE chain
  //    under waitUntil: a browser that leaves while Postgres reserves cancels the request, never
  //    the record (an unrecorded hold would expire into a full charge).
  if (lockLost.signal.aborted) {
    // The lock already went to another turn: this one reserves nothing and records nothing.
    releaseLock();
    return deps.error(503, MESSAGES.unavailable);
  }
  const reserving = deps.usage.begin(prepared.reservation);
  deps.waitUntil(reserving
    .then((reserved) => (reserved.ok ? deps.assistant("/turn/reserved", { method: "POST", body: { turnId, reservationId: reserved.reservationId } }) : null))
    .catch(() => null));
  const reservation = await reserving;
  if (!reservation.ok) {
    releaseLock();
    return reservationError(reservation, deps);
  }
  const reservationId = reservation.reservationId;
  try {
    prepared.onReserved?.();
  } catch {
    // Bookkeeping only; it never stands between a paid turn and its answer.
  }

  // 4–5. The answer. The stream opens NOW and the model is called inside it: the browser hears from
  //      the server at once and all along, whatever the tool rounds and the provider chain take.
  //      (The model used to be called first, with nothing sent meanwhile: a slow provider plus its
  //      fallback outlasted the browser's 20 s stall timer, and the turn died holding lock and money.)
  const ids = { conversationId, userMessageId, assistantMessageId: crypto.randomUUID() };
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const { promptChars, promptVersion, attachments, finalize, toolNotes, proposals } = prepared;
  const callModel = prepared.call;
  const reservedModel = prepared.reservation.modelId;

  const pipeline = (async () => {
    const writer = writable.getWriter();
    const encoder = new TextEncoder();
    // Cancels the model only when the lock is lost or the answer never starts (timeout) — not when
    // the member leaves: closing the tab must not stop the work; the turn finishes and stores.
    const cancel = new AbortController();
    let clientGone = false;
    let upstreamReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    const markClientGone = () => {
      if (clientGone) return;
      clientGone = true;
      console.log(JSON.stringify({ event: "ai_turn_client_gone", assistant: plan.assistant, finishing: true }));
    };
    writer.closed.catch(markClientGone);
    // The lock went to another turn (heldLock): this answer stops where it is.
    const stopForLostLock = () => {
      console.warn(JSON.stringify({ event: "ai_turn_lock_lost", assistant: plan.assistant }));
      cancel.abort();
      upstreamReader?.cancel().catch(() => {});
    };
    if (lockLost.signal.aborted) stopForLostLock();
    else lockLost.signal.addEventListener("abort", stopForLostLock, { once: true });
    let lastWrite = Date.now();
    const write = async (chunk: string) => {
      if (clientGone) return;
      lastWrite = Date.now();
      const stall = wait(CLIENT_STALL_MS);
      // Never rejects: a write the browser refused, or one it never took, both mean it is gone.
      const taken = writer.write(encoder.encode(chunk)).then(() => true, () => false);
      const delivered = await Promise.race([taken, stall.done.then(() => false)]);
      stall.clear();
      if (!delivered) markClientGone();
    };
    const send = (event: Record<string, unknown>) => write(`data: ${JSON.stringify(event)}\n\n`);
    const keepAlive = async () => {
      if (Date.now() - lastWrite >= KEEPALIVE_INTERVAL_MS) await write(": keep-alive\n\n");
    };
    // At least one byte every KEEPALIVE_INTERVAL_MS for the WHOLE turn — tool rounds, a provider
    // waited out or replaced, silent reasoning, storing — so the browser's stall timer only fires
    // on a connection that really died. A provider that went silent is the server's to end
    // (UPSTREAM_IDLE_MS), with an error the page can act on.
    const heartbeat = setInterval(() => void keepAlive(), KEEPALIVE_INTERVAL_MS / 2);

    // What the answer cost once its read is over (readUpstream never throws), and whether the
    // browser was shown any of it: a turn that fails after that pays for what it produced.
    let spent: { tokens: ProviderUsage; modelId: string; estimated: boolean; shown: boolean } | null = null;
    let moneyHeld = true;
    const giveMoneyBack = async (reason: string) => {
      if (!moneyHeld) return;
      moneyHeld = false;
      await deps.usage.release(reservationId, reason).catch(() => null);
    };
    const settle = (tokens: ProviderUsage, modelId: string, estimated: boolean) => {
      moneyHeld = false;
      return deps.usage.settle({ reservationId, inputTokens: tokens.inputTokens, outputTokens: tokens.outputTokens, modelId, tokensEstimated: estimated, promptVersion });
    };
    // A turn that ends with no answer to store: the tool rounds that ran for the member are settled at
    // the provider's counts (the rest of the hold goes back with it); a turn that spent nothing gets its
    // whole hold back. Awaited, so the money is back before the browser hears of the failure.
    const closeUnanswered = async (call: TurnModelCall | null, reason: string) => {
      if (!moneyHeld) return;
      const rounds = roundsSpent(call);
      if (!rounds || !call) {
        await giveMoneyBack(reason);
        return;
      }
      await settle(rounds, call.modelId, false).catch(() => null);
    };
    // The call once its answer has started: what its tool rounds spent is settled on any later failure.
    let started: TurnModelCall | null = null;

    try {
      await send({ type: "start", ...ids });
      const calling = callModel(cancel.signal);
      const call = await untilAnswerStarts(calling, cancel, reservedModel);
      if (call === "gone") {
        // Only a lost lock aborts before the answer starts (closing the tab does not). Tool rounds
        // that ran meanwhile are settled; a member still reading is told so the page can ask again.
        await closeUnanswered(await abandonedCall(calling), "O turno perdeu o bloqueio");
        await lock.release();
        await send({ type: "error", code: "interrupted", message: MESSAGES.interrupted });
        return;
      }
      if (call === "timeout" || !call.upstream || !call.upstream.ok || !call.upstream.body) {
        const code = call === "timeout" ? "timeout" : "upstream";
        if (call !== "timeout" && call.upstream) await discard(call.upstream);
        console.error(JSON.stringify({
          event: call === "timeout" ? "ai_turn_start_timeout" : "ai_turn_upstream_unavailable",
          assistant: plan.assistant,
          stage: call === "timeout" ? "deadline" : call.stage,
          status: call === "timeout" ? 0 : call.upstream?.status ?? 0,
        }));
        // Money and lock go back BEFORE the browser hears of it: its retry is never refused as busy,
        // nor held to a limit by this turn's hold.
        await closeUnanswered(call === "timeout" ? await abandonedCall(calling) : call, "O modelo não respondeu");
        await lock.release();
        await send({ type: "error", code, message: MESSAGES.upstream });
        return;
      }
      started = call;
      console.log(JSON.stringify({ event: "ai_turn_served", assistant: plan.assistant, stage: call.stage, clientGone }));

      for (const event of call.events ?? []) await send(event);
      upstreamReader = call.upstream.body.getReader();
      // A lost lock stops the read; a gone client does not — the answer finishes and is stored.
      if (lockLost.signal.aborted) upstreamReader.cancel().catch(() => {});
      // A read cut by a lost lock is NOT a complete answer: it must never be stored as one.
      const result = await readUpstream(upstreamReader, (text) => send({ type: "delta", text }), () => lockLost.signal.aborted, {
        onActivity: keepAlive,
        onWorking: (active) => send({ type: "working", active }),
      });
      const streamed = result.usage ?? {
        inputTokens: Math.ceil(promptChars / SETTLE_CHARS_PER_TOKEN),
        outputTokens: Math.ceil(result.text.length / SETTLE_CHARS_PER_TOKEN),
      };
      // What the tool rounds spent before the answer streamed is settled with it.
      const tokens = {
        inputTokens: streamed.inputTokens + (call.extraUsage?.inputTokens ?? 0),
        outputTokens: streamed.outputTokens + (call.extraUsage?.outputTokens ?? 0),
      };
      spent = { tokens, modelId: call.modelId, estimated: !result.usage, shown: result.text.trim().length > 0 };
      // What is stored and shown: no internal context the model echoed, an answer that ran out of
      // room cut back to its last complete sentence instead of ending in the middle of a word, and
      // only the links the plan allows.
      const cleaned = result.ended ? finalizeAssistantText(result.text, result.finishReason) : "";
      const finalText = cleaned && finalize ? finalize(cleaned) : cleaned;
      const answered = result.ended && finalText.length > 0;
      if (result.finishReason === "length") {
        console.warn(JSON.stringify({ event: "ai_turn_truncated", assistant: plan.assistant, model: call.modelId, kept: answered }));
      }
      lock.stop();

      if (answered) {
        // A settlement that fails is the money path's own business (it retries, and an unsettled
        // hold expires at the held amount): it never turns a stored answer into an error.
        const settling = settle(tokens, call.modelId, !result.usage).catch(() => null);
        deps.waitUntil(settling);
        const stored = await storeExchange(deps, {
          turnId,
          conversationId,
          user: { id: ids.userMessageId, content: storeContent, ...(attachments?.length ? { attachments } : {}) },
          assistant: {
            id: ids.assistantMessageId,
            content: finalText,
            model: call.modelId,
            promptVersion,
            inputTokens: tokens.inputTokens,
            outputTokens: tokens.outputTokens,
            reservationId,
            // Read now, once the answer has streamed: tools asked for after its text ran meanwhile.
            ...(toolNotes ? { toolNotes: toolNotes() } : {}),
            ...(proposals ? { proposals: proposals() ?? undefined } : {}),
          },
        });
        // An exchange that could not be stored still frees the member for their next message.
        if (!stored) await lock.release();
        // The usage figures ride on `done` when the settlement is quick; it goes on regardless.
        const settleWait = wait(SETTLE_WAIT_MS);
        const settled = await Promise.race([settling, settleWait.done.then(() => null)]);
        settleWait.clear();
        for (const event of call.lateEvents?.() ?? []) await send(event);
        // The page replaces what it painted from the deltas with this text when they differ.
        await send({ type: "done", ...ids, usage: settled && settled.ok ? settled.usage : null, ...(finalText !== result.text ? { text: finalText } : {}) });
      } else if (result.ended) {
        const text = answerWhenEmpty(message);
        await closeUnanswered(call, "O modelo não deu resposta");
        const rounds = call.extraUsage ?? { inputTokens: 0, outputTokens: 0 };
        const stored = await storeExchange(deps, {
          turnId,
          conversationId,
          user: { id: ids.userMessageId, content: storeContent, ...(attachments?.length ? { attachments } : {}) },
          assistant: {
            id: ids.assistantMessageId,
            content: text,
            model: call.modelId,
            promptVersion,
            inputTokens: rounds.inputTokens,
            outputTokens: rounds.outputTokens,
            reservationId,
            ...(toolNotes ? { toolNotes: toolNotes() } : {}),
            ...(proposals ? { proposals: proposals() ?? undefined } : {}),
          },
        });
        if (!stored) await lock.release();
        await send({ type: "delta", text });
        await send({ type: "done", ...ids, usage: null, text });
      } else {
        if (result.text.trim()) deps.waitUntil(settle(tokens, call.modelId, !result.usage).catch(() => null));
        else await closeUnanswered(call, "O modelo não deu resposta");
        await lock.release();
        console.warn(JSON.stringify({ event: "ai_turn_unanswered", assistant: plan.assistant, code: "interrupted", clientGone, lockLost: lockLost.signal.aborted }));
        await send({ type: "error", code: "interrupted", message: MESSAGES.interrupted });
      }
    } catch {
      // Whatever went wrong, nothing is left held and the browser is told. An answer that already
      // showed text pays for what was produced, like any other cut answer; one that showed nothing
      // costs only the tool rounds that ran before it.
      console.error(JSON.stringify({ event: "ai_turn_failed", assistant: plan.assistant }));
      if (moneyHeld && spent?.shown) {
        deps.waitUntil(settle(spent.tokens, spent.modelId, spent.estimated).catch(() => null));
      } else {
        await closeUnanswered(started, "A resposta falhou");
      }
      await lock.release();
      await send({ type: "error", code: "interrupted", message: MESSAGES.interrupted });
    } finally {
      clearInterval(heartbeat);
      lock.stop();
      try {
        // A browser that went away (or stopped taking bytes) gets the stream aborted, NOT awaited:
        // an abort waits for the write in flight, which a browser that stopped reading never takes.
        if (clientGone) void writer.abort().catch(() => {});
        else await writer.close();
      } catch {
        // The browser already went away.
      }
    }
  })();
  deps.waitUntil(pipeline);

  // No usage header: the stream answers 200 even when the turn then fails, and a page that painted
  // the hold from a header would show it as spent until the next turn. The settled figures ride
  // on `done`; a turn that failed changed nothing the page has to show.
  return new Response(readable, { headers: deps.sseHeaders });
}

/**
 * The brain instructions a prompt will carry (the same selection the prompt builders make), so
 * the usage charts count what the model really read — and an over-budget brain is never silent.
 */
export function brainForPrompt<T extends BrainInstruction>(brain: ReadonlyArray<T>, assistant: TurnAssistantId | "dashboard"): T[] {
  const selection = selectBrainInstructions(brain);
  if (selection.omitted.length > 0) {
    console.warn(JSON.stringify({
      event: "ai_brain_over_budget",
      assistant,
      included: selection.included.length,
      omitted: selection.omitted.length,
      totalChars: selection.totalChars,
    }));
  }
  return selection.included;
}

// ---------------------------------------------------------------------------------------
// Text turns: the history cleaned and trimmed to the chat budget, then the new message.
// ---------------------------------------------------------------------------------------

/** History as the model reads it back: without internal context an older answer echoed. */
export function cleanHistory(history: TurnHistoryMessage[]): TurnHistoryMessage[] {
  return history
    .map((m) => ({ role: m.role, content: stripInternalContext(m.content) }))
    .filter((m) => m.content.length > 0);
}

function textTurn(
  d: TextModelDeps,
  input: { system: string; history: TurnHistoryMessage[]; message: string; promptVersion: string; temperature?: number },
): PreparedTurn | Response {
  const bounded = d.boundHistory([...cleanHistory(input.history), { role: "user", content: input.message }]);
  if (bounded.length === 0 || bounded[bounded.length - 1].role !== "user") return d.error(400, MESSAGES.invalid);
  const conversation: ModelMessage[] = [
    { role: "system", content: withServerSafetyRules(input.system) },
    ...bounded,
  ];
  const promptChars = conversation.reduce((sum, m) => sum + m.content.length, 0);
  return {
    promptVersion: input.promptVersion,
    reservation: {
      feature: AI_FEATURE.chat,
      modelId: d.modelId,
      estimatedInputTokens: Math.ceil(promptChars / RESERVE_CHARS_PER_TOKEN),
      maxOutputTokens: TURN_MAX_OUTPUT_TOKENS,
    },
    promptChars,
    call: (signal) => d.callModel({ conversation, maxTokens: TURN_MAX_OUTPUT_TOKENS, temperature: input.temperature, signal }),
  };
}

// ---------------------------------------------------------------------------------------
// Discovery: "Organizar a minha ideia com o Panfilo.ai".
// ---------------------------------------------------------------------------------------

/**
 * The platform for what the user said: `userMessages` are their own messages, oldest first, the
 * one being answered last (worker/ai/platformContext.ts). Never fails: no items is an answer.
 */
export type FindPlatform = (userMessages: string[]) => Promise<PlatformFinding>;

/**
 * The user's own messages of a conversation, oldest first, then the one being answered. A specialist's
 * answer the platform put in the chat (src/lib/panfiloUpdates.ts) is stored as a question but is not theirs.
 */
export function userMessagesOf(history: readonly TurnHistoryMessage[], message: string): string[] {
  return [...history, { role: "user", content: message }]
    .filter((m) => m.role === "user" && !isPanfiloUpdateMessage(m.content))
    .map((m) => m.content);
}

/**
 * Keeps only the platform links this answer may carry: sections, the items it was given, and items
 * already linked earlier — and drops a listed item that does not exist (keepKnownPlatformLinks).
 */
function platformLinkCheck(
  finding: PlatformFinding,
  history: readonly TurnHistoryMessage[],
  message = "",
  language = "pt",
): (text: string) => string {
  const earlier = history.filter((m) => m.role === "assistant").map((m) => m.content);
  const allowed = allowedPlatformLinks(finding.items, earlier);
  const titles = knownItemTitles(finding.items, earlier);
  return (text) => {
    const withoutLoading = ensureUsefulCvAnswer(stripCvLoadingNarration(text), message, language);
    const kept = keepKnownPlatformLinks(withoutLoading, allowed, titles);
    if (kept !== withoutLoading) {
      console.warn(JSON.stringify({
        event: "ai_turn_unknown_link_removed",
        linesDropped: withoutLoading.split("\n").length - kept.split("\n").length,
      }));
    }
    // What exists and was only written as words (a group, a specialist) opens on a tap.
    return linkNamedItems(kept, finding.items, earlier);
  };
}

export interface DiscoveryPlanDeps extends TextModelDeps {
  loadState: () => Promise<DiscoveryState | null>;
  findPlatform: FindPlatform;
  loadLegacy: () => Promise<LegacyMessage[] | null>;
  /** Records the instructions the prompt carried (feature "discovery_chat"). */
  logBrainUsage: (included: ReadonlyArray<BrainInstruction>) => Promise<void>;
  waitUntil: (promise: Promise<unknown>) => void;
}

/** `now`: the user's date and time as the prompt shows it (formatPromptNow in panfiloText.ts). */
export function discoveryPlan(input: { language: string; now: string }, d: DiscoveryPlanDeps): TurnPlan {
  // Started now, in parallel with the object's lock and history.
  const statePromise = d.loadState().catch(() => null);
  return {
    assistant: "discovery",
    kind: "discovery",
    opening: getDiscoveryOpening(input.language),
    historyLimit: DISCOVERY_HISTORY_LIMIT,
    headLimit: DISCOVERY_HEAD_LIMIT,
    loadLegacy: d.loadLegacy,
    prepare: async (history, message, head) => {
      // What the platform has for what the user said is looked up from their own messages —
      // never from the profile — while the profile, documents and brain finish loading.
      const [state, platform] = await Promise.all([
        statePromise,
        d.findPlatform(userMessagesOf([...head, ...history], message)).catch(() => EMPTY_PLATFORM_FINDING),
      ]);
      if (!state) return d.error(503, MESSAGES.unavailable);
      // The state lines (understanding check) read the opening too; the model gets the newest messages.
      const conversation: TurnHistoryMessage[] = [...head, ...history, { role: "user", content: message }];
      const brain = brainForPrompt(state.brain, "discovery");
      const system = buildDiscoveryFastSystemPrompt({
        language: input.language,
        conversation,
        profile: state.profile,
        documents: state.documents,
        platform,
        brain,
        now: input.now,
      });
      const turn = textTurn(d, { system, history, message, promptVersion: DISCOVERY_PROMPT_VERSION });
      if (turn instanceof Response) return turn;
      return {
        ...turn,
        onReserved: () => d.waitUntil(d.logBrainUsage(brain)),
        finalize: platformLinkCheck(platform, [...head, ...history], message, input.language),
      };
    },
  };
}

// ---------------------------------------------------------------------------------------
// Interview simulation: officer / specialist personas, and the document hand-over turn.
// ---------------------------------------------------------------------------------------

export interface InterviewPlanDeps extends TextModelDeps {
  userId: string;
  loadProfile: () => Promise<Record<string, unknown> | null>;
  loadBrain: () => Promise<BrainInstruction[] | null>;
  /** Records the instructions the prompt carried (feature "interview_chat"). */
  logBrainUsage: (included: ReadonlyArray<BrainInstruction>) => Promise<void>;
  waitUntil: (promise: Promise<unknown>) => void;
  loadLegacy: () => Promise<LegacyMessage[] | null>;
  loadDocument: (documentId: string) => Promise<ReviewDocumentRow | null | "error">;
  readFile: (key: string) => Promise<Uint8Array | null | "too_large">;
  visionModelId: string;
  callVision: (body: unknown) => Promise<VisionCall>;
  /** Only the questions mode looks anything up: the officer of the simulation recommends nothing. */
  findPlatform: FindPlatform;
}

export function interviewPlan(
  input: { language: string; now: string; role: InterviewRole; mode: InterviewMode; documentId: string | null },
  d: InterviewPlanDeps,
): TurnPlan {
  const profilePromise = d.loadProfile().catch(() => null);
  const brainPromise = d.loadBrain().catch(() => null);
  return {
    assistant: "interview",
    kind: "interview",
    opening: getInterviewOpening(input.role, input.mode, input.language),
    historyLimit: INTERVIEW_HISTORY_LIMIT,
    loadLegacy: d.loadLegacy,
    prepare: async (history, message) => {
      const doubts = input.mode === "doubts" && !input.documentId;
      const [profile, allBrain, platform] = await Promise.all([
        profilePromise,
        brainPromise,
        doubts ? d.findPlatform(userMessagesOf(history, message)).catch(() => EMPTY_PLATFORM_FINDING) : Promise.resolve(EMPTY_PLATFORM_FINDING),
      ]);
      if (!profile || !allBrain) return d.error(503, MESSAGES.unavailable);
      const brain = brainForPrompt(allBrain, "interview");
      const system = buildInterviewSystemPrompt(input.mode, input.role, input.language, profile, brain, input.now, doubts ? platform : undefined);
      const onReserved = () => d.waitUntil(d.logBrainUsage(brain));
      // Every answer, the officer's too, keeps only links that exist.
      const finalize = platformLinkCheck(platform, history, message, input.language);
      if (!input.documentId) {
        const turn = textTurn(d, { system, history, message, promptVersion: INTERVIEW_PROMPT_VERSION, temperature: 0.5 });
        return turn instanceof Response ? turn : { ...turn, onReserved, finalize };
      }

      // The candidate hands over a document: the server reads the file itself.
      const document = await d.loadDocument(input.documentId);
      if (document === "error") return d.error(503, MESSAGES.unavailable);
      if (!document) return d.error(404, MESSAGES.documentNotFound);
      if (!document.storage_key) return d.error(409, MESSAGES.documentNoFile);
      if (!document.storage_key.startsWith(`private/journey/${d.userId}/`)) {
        console.error(JSON.stringify({ event: "ai_turn_foreign_document_key" }));
        return d.error(404, MESSAGES.documentNotFound);
      }
      const file = await d.readFile(document.storage_key);
      if (file === "too_large") return d.error(413, MESSAGES.documentTooLarge);
      if (!file) return d.error(409, MESSAGES.documentNoFile);
      const mimeType = sniffReviewMimeType(file);
      if (!mimeType) return d.error(415, MESSAGES.documentUnsupported);

      const prompt = buildInterviewDocumentPrompt({
        system,
        transcript: interviewTranscript([...cleanHistory(history), { role: "user", content: message }]),
        documentTitle: document.title,
      });
      const promptChars = prompt.length + AI_SERVER_SAFETY_RULES.length;
      const data = toBase64(file);
      return {
        promptVersion: INTERVIEW_PROMPT_VERSION,
        reservation: {
          feature: AI_FEATURE.vision,
          modelId: d.visionModelId,
          estimatedInputTokens: Math.ceil(promptChars / RESERVE_CHARS_PER_TOKEN) + FILE_TOKEN_ALLOWANCE,
          maxOutputTokens: VISION_MAX_OUTPUT_TOKENS,
        },
        promptChars,
        attachments: [{ documentId: document.id, title: document.title }],
        onReserved,
        finalize,
        call: async () => {
          const vision = await d.callVision({
            systemInstruction: { parts: [{ text: AI_SERVER_SAFETY_RULES }] },
            contents: [{ role: "user", parts: [{ text: prompt }, { inlineData: { mimeType, data } }] }],
            generationConfig: { maxOutputTokens: VISION_MAX_OUTPUT_TOKENS },
          });
          if (!vision.ok) return { upstream: null, stage: "vision", modelId: vision.modelId || d.visionModelId };
          return { upstream: syntheticUpstream(vision.text, vision.usage), stage: "vision", modelId: vision.modelId || d.visionModelId };
        },
      };
    },
  };
}
