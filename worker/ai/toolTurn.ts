import type { BrainInstruction } from "../../src/lib/panfiloBrain";
import {
  DASHBOARD_PROMPT_VERSION,
  PROPOSAL_NOTE_MARK,
  buildDashboardSystemPrompt,
  getDashboardOpening,
  proposalNoteLabel,
  type DashboardProposal,
  type DashboardToolResult,
} from "../../src/lib/panfiloDashboard";
import { allowedPlatformLinks, isPlatformItemLink, keepKnownPlatformLinks, knownItemTitles, linkNamedItems, type PlatformItem } from "../../src/lib/panfiloPlatform";
import type { DiscoveryDocument } from "../../src/lib/panfiloDiscovery";
import { proposalRelation } from "../../src/lib/panfiloProposals";
import { stripInternalContext } from "../../src/lib/panfiloText";
import { TOOL_NOTES_MAX_CHARS, type TurnHistoryMessage } from "./assistant";
import { inventedClaimToolNote, latestFakeToolClaimFromText } from "./remintProposal";
import type { ContinueAfter } from "./toolStream";
import { withServerSafetyRules } from "./safety";
import { TOOL_DEFINITIONS, findTool, type ToolDefinition, type ToolPreview } from "./tools/registry";
import { toolsForModel, type ToolRunOutcome } from "./tools/executor";
import type { BeginTurnInput } from "./usage";
import {
  TURN_MAX_OUTPUT_TOKENS,
  brainForPrompt,
  syntheticUpstream,
  type ModelMessage,
  type PreparedTurn,
  type TextModelDeps,
  type TurnModelCall,
  type TurnPlan,
} from "./turn";

/**
 * Panfilo.ai with typed tools (worker/ai/tools), as one v2 turn.
 *
 * THE TOOL LOOP IS SHARED. runToolRounds + completeToolTurn are what the Painel de Viagem chat
 * (worker/ai/panelTurn.ts — the one general assistant, the discovery conversation with tools)
 * runs, and what dashboardPlan below runs for a browser that still sends assistant "dashboard"
 * (the Relocação tab had a chat of its own before it was merged into the panel's).
 *
 * HOW A TURN RUNS. After the money is reserved (runAssistantTurn calls `call()` only then), the
 * model is asked — without streaming — what it needs, with the tool list. Up to MAX_TOOL_ROUNDS
 * times: every read tool it calls runs as the member and its answer joins the prompt; every
 * write tool becomes a PROPOSAL (the executor mints a confirmation token for those exact
 * arguments) that the browser shows as a card — nothing is written on the model's say-so. When
 * the model stops calling tools, the answer is streamed from a last call whose prompt carries
 * the tool results and the proposals; if the model already answered in the first round without
 * any tool, that text is streamed as it is (one call, not two).
 *
 * DEGRADES HONESTLY. A provider that does not support tools, or answers nothing usable, leaves
 * the model with the dashboard state alone (read once, before the rounds) and the answer is
 * still streamed; the member never sees a failed turn because of a tool.
 *
 * WHAT THE MODEL MAY LINK: the platform's sections, and the items the tools returned (jobs,
 * accommodation) — every other platform link in the answer becomes its words
 * (keepKnownPlatformLinks), exactly as in the discovery chat.
 *
 * NO CALL WRITES PAST THE HOLD. The turn reserves toolTurnOutputTokens before it runs, and every
 * round is sent with the output room that hold still has for it (roundRoom), the answer's own room
 * always kept: the settlement never charges above the hold, so a call allowed more would be free.
 */

/** A booking from scratch is four steps: specialist → services → free times → book_service. */
export const MAX_TOOL_ROUNDS = 4;

/**
 * What the tool loop reads of a tool besides running it: whether it only reads (a read asked again
 * with the same arguments is not run twice), what a change acts on (one card per target), and what
 * the model may read of its answer. The member's registry unless a turn brings its own — HIMMIH
 * Business has tools of its own (worker/business/panfilo/tools.ts) and never the member's.
 */
export interface ToolCatalog {
  find(name: unknown): Pick<ToolDefinition, "kind" | "target" | "forModel"> | null;
}

export const MEMBER_TOOL_CATALOG: ToolCatalog = Object.freeze({ find: findTool });
/** A tool answer the model reads is bounded; the page gets the full result through /api/ai/tools/run. */
const TOOL_RESULT_MAX_CHARS = 3_500;
/** The reservation over-estimates the prompt; the settlement estimate does not. */
const RESERVE_CHARS_PER_TOKEN = 3;
/** Output tokens one tool round may use (arguments, or a short answer). */
export const TOOL_ROUND_MAX_TOKENS = 1_024;
/** What the tool answers may add to the final prompt, for the reservation only. */
const TOOL_RESULTS_TOKEN_ALLOWANCE = 4_000;

export interface ModelToolCall {
  id: string;
  name: string;
  /** The arguments as the provider sent them (JSON text); parsed and validated by the executor. */
  arguments: string;
}

export interface ToolRound {
  ok: boolean;
  calls: ModelToolCall[];
  /** The answer text when the model answered without (more) tools. */
  text: string | null;
  usage: { inputTokens: number; outputTokens: number } | null;
}

/**
 * What a streamed round of a panel turn turned out to be (worker/ai/toolStream.ts reads it from the
 * provider's stream, which carries the tool list):
 *   - answer: the model chose to write — this stream IS the turn's answer, token by token, in one call;
 *   - round: the model asked for tools (or said nothing): the round's calls, to run;
 *   - unavailable, "refused": the provider answered, but not with a usable stream (streaming with
 *     tools may simply not be supported) — the rounds run as plain calls;
 *   - unavailable, "outage": it did not answer at all, in time, or went silent — a plain call would
 *     fail the same way and cost its own timeout, so no tool round is tried this turn and the
 *     answer's own provider chain takes over.
 */
export type StreamedRound =
  | { kind: "answer"; upstream: Response; model?: string }
  | { kind: "round"; round: ToolRound }
  | { kind: "unavailable"; reason: "refused" | "outage" };

/** What the tool rounds need besides the text model: the model WITH the tool list, and the executor. */
export interface ToolRoundsDeps {
  /** One non-streaming call with the tools (the provider chain's journey model). `signal`: the turn's cancellation. */
  callModelWithTools: (input: { conversation: ModelMessage[]; tools: ReturnType<typeof toolsForModel>; maxTokens: number; signal?: AbortSignal }) => Promise<ToolRound>;
  /** The executor, as the member: reads run, writes come back as confirmation_required. */
  runTool: (name: string, args: unknown) => Promise<ToolRunOutcome>;
  maxRounds?: number;
  /**
   * Every round, streamed: when the model answers — at once, or after the tools it asked for ran —
   * the member watches the answer being written, as in any chat, from the same call; only when it
   * asks for tools does the turn wait for them. Absent: every round is a plain call and the answer
   * is one more call after them (the dashboard assistant).
   *
   * `maxTokens`: the most this round may write — the room the turn's hold has left for it (see
   * roundRoom). The provider call must be sent with it as its output limit: a round sent with more
   * could write past what the turn reserved, and the settlement never charges above the hold.
   */
  streamRound?: (input: { conversation: ModelMessage[]; tools: ReturnType<typeof toolsForModel>; maxTokens: number; signal?: AbortSignal; continueAfter?: ContinueAfter }) => Promise<StreamedRound>;
}

export interface DashboardPlanDeps extends TextModelDeps, ToolRoundsDeps {
  loadDashboard: () => Promise<unknown>;
  loadBrain: () => Promise<BrainInstruction[] | null>;
  logBrainUsage: (included: ReadonlyArray<BrainInstruction>) => Promise<void>;
  waitUntil: (promise: Promise<unknown>) => void;
}

/** The items a tool answer carries, so the model may link them (jobs, accommodation, community groups). */
export function platformItemsFromToolResult(tool: string, result: unknown): PlatformItem[] {
  if (!result || typeof result !== "object") return [];
  const matches = (result as { matches?: unknown }).matches;
  if (!Array.isArray(matches)) return [];
  const kind = tool === "search_jobs" ? "job"
    : tool === "search_accommodation" ? "accommodation"
      : tool === "search_groups" ? "community_group"
        : tool === "search_specialists" || tool === "search_mentors" || tool === "find_case_specialists" ? "specialist"
          : tool === "search_products" ? "product"
            : null;
  if (!kind) return [];
  return matches.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const { title, name, link, video_sessions: sessions } = row as { title?: unknown; name?: unknown; link?: unknown; video_sessions?: unknown };
    // Jobs and listings have a title; a group has a name.
    const label = typeof title === "string" ? title : typeof name === "string" ? name : null;
    if (label === null || typeof link !== "string" || !isPlatformItemLink(link)) return [];
    // A mentor's video sessions are booked on the same page (the specialist's services): their titles open it too.
    const sessionTitles = tool === "search_mentors" && Array.isArray(sessions)
      ? sessions.flatMap((session) => (session && typeof session === "object" && typeof (session as { title?: unknown }).title === "string" ? [(session as { title: string }).title] : []))
      : [];
    return [label, ...sessionTitles].map((itemTitle) => ({ kind, title: itemTitle, link, facts: [] }));
  });
}

function boundedJson(value: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(value) ?? "null";
  } catch {
    return "null";
  }
  return text.length <= TOOL_RESULT_MAX_CHARS ? text : `${text.slice(0, TOOL_RESULT_MAX_CHARS - 1)}…`;
}

function parseArguments(raw: string): { ok: true; value: unknown } | { ok: false } {
  if (!raw.trim()) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

/** The most one tool call may take: past it, the model is told the tool is unavailable this turn. */
const TOOL_TIMEOUT_MS = 10_000;

/** One tool call the model asked for: its arguments checked, and an outcome within TOOL_TIMEOUT_MS, whatever happens. */
async function runToolCall(call: ModelToolCall, deps: ToolRoundsDeps): Promise<ToolRunOutcome | "invalid_arguments"> {
  const parsed = parseArguments(call.arguments);
  if (!parsed.ok) return "invalid_arguments";
  const unavailable = (message: string): ToolRunOutcome => ({ status: "error", name: call.name, code: "unavailable", message });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ToolRunOutcome>((resolve) => {
    timer = setTimeout(() => {
      console.warn(JSON.stringify({ event: "ai_tool_timeout", tool: call.name }));
      resolve(unavailable("The tool did not answer in time."));
    }, TOOL_TIMEOUT_MS);
  });
  try {
    return await Promise.race([deps.runTool(call.name, parsed.value).catch(() => unavailable("The tool is unavailable right now.")), late]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function cleanHistory(history: TurnHistoryMessage[]): TurnHistoryMessage[] {
  return history
    .map((m) => ({ role: m.role, content: stripInternalContext(m.content) }))
    .filter((m) => m.content.length > 0);
}

/** A change the model asked for, with the token the executor minted for those exact arguments. */
export type ToolProposal = DashboardProposal & { args: Record<string, unknown>; token: string; expiresAt: number; preview?: ToolPreview };

/**
 * What the model is told about a change that waits for the member: the facts the card shows, so what it
 * says matches the card — never the brief the member wrote for the specialists, nor any specialist's words.
 */
function previewFacts(preview: ToolPreview): Record<string, unknown> {
  switch (preview.kind) {
    case "booking":
      return {
        service: preview.serviceTitle,
        specialist: preview.businessName,
        starts_at: preview.startsAt,
        minutes: preview.minutes,
        price: preview.price,
        currency: preview.currency,
        // auto: confirmed at once; manual: the specialist has to approve it.
        confirmation: preview.confirmation,
        mode: preview.mode,
      };
    case "quote_request":
      return {
        recipients: preview.recipients.length,
        specialists: preview.recipients.map((recipient) => recipient.name),
        title: preview.title,
        case_type: preview.caseType,
        kind: preview.helpKind,
        country: preview.country,
        mode: preview.mode,
        window: preview.window,
        answer_hours: preview.answerHours,
        sensitive: preview.sensitive,
      };
    case "quote_accept":
      return {
        specialist: preview.specialist,
        request_ref: preview.requestRef,
        starts_at: preview.startsAt,
        minutes: preview.minutes,
        price: preview.price,
        currency: preview.currency,
        includes_taxes: preview.includesTaxes,
        mode: preview.mode,
        confirmation: preview.confirmation,
        valid_until: preview.validUntil,
      };
    case "quote_adjust":
      return {
        specialist: preview.specialist,
        request_ref: preview.requestRef,
        target_price: preview.targetPrice,
        currency: preview.currency,
        target_minutes: preview.targetMinutes,
        other_times: preview.otherTimes,
      };
  }
}

/** What a proposed change acts on — the tool's own target, else its exact arguments: one card each in a turn. */
/** Cards as the browser and the Durable Object keep them (SSE `proposals` / proposals_json). */
export function proposalItemsOf(proposals: ReadonlyArray<ToolProposal>, catalog: ToolCatalog = MEMBER_TOOL_CATALOG) {
  return proposals.map(({ tool, summary, args, token, expiresAt, preview }) => ({
    tool,
    summary,
    args,
    token,
    expiresAt,
    target: proposalTarget(tool, args, catalog),
    ...(preview ? { preview } : {}),
  }));
}

function proposalTarget(tool: string, args: Record<string, unknown>, catalog: ToolCatalog = MEMBER_TOOL_CATALOG): string {
  return catalog.find(tool)?.target?.(args) ?? JSON.stringify(args);
}

/** What one turn's tool rounds collect: the tools' answers, the changes proposed, the items they may link. */
export interface ToolLoopState {
  toolResults: DashboardToolResult[];
  proposals: ToolProposal[];
  items: PlatformItem[];
  /** The reads that answered this turn, by tool and arguments (readKey): asked again, they are not run again. */
  reads: Set<string>;
  /**
   * Prose from a tool round with zero function calls (allowDirect false). Remint / forced rounds
   * recover invented `[tool → …]` claims from it before finalize scrubs them from the answer.
   */
  toollessProse?: string;
}

export function newToolLoopState(): ToolLoopState {
  return { toolResults: [], proposals: [], items: [], reads: new Set() };
}

/** The argument names a call sent, before any tool made a default explicit. */
function sentKeys(call: ModelToolCall): ReadonlySet<string> {
  const parsed = parseArguments(call.arguments);
  return new Set(parsed.ok && parsed.value && typeof parsed.value === "object" && !Array.isArray(parsed.value) ? Object.keys(parsed.value) : []);
}

/** A read call's identity in a turn — its tool and its arguments in any order — or null for a write or arguments that do not parse. */
function readKey(call: ModelToolCall, catalog: ToolCatalog): string | null {
  if (catalog.find(call.name)?.kind !== "read") return null;
  const parsed = parseArguments(call.arguments);
  if (!parsed.ok || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) return null;
  const args = parsed.value as Record<string, unknown>;
  return `${call.name}:${JSON.stringify(Object.keys(args).sort().map((key) => [key, args[key]]))}`;
}

/** Each tool answer kept in an answer's notes: enough for its ids, titles and first free times. */
const TOOL_NOTE_ENTRY_MAX_CHARS = 1_200;
/** All of one answer's notes but the short lines of changes (worker/ai/assistant.ts bounds them all at TOOL_NOTES_MAX_CHARS). */
const TOOL_NOTES_TOTAL_MAX_CHARS = 3_000;
/**
 * Tools whose answer the next turns' prompt carries fresh anyway (the profile, the plan, the dashboard,
 * the budget): their notes only say they ran — the member's profile is not kept a second time. The
 * quotes specialists sent change and expire: they are read again, never carried forward.
 */
const NOTE_RAN_ONLY = new Set(["get_user_profile", "get_profile_visits", "get_relocation_plan", "get_dashboard_summary", "get_budget_summary", "get_quote_requests", "get_talent_profile", "get_open_job", "list_cv_types", "suggest_cv_type"]);

/**
 * Where a right id comes from, for the model, when a write tool did not find the one it sent: the tool's
 * own message is written for the member, who reads it on a card too ("Essa tarefa já não está no teu
 * plano"), and a model reading only that told the member a task was gone (review, 2026-10-25).
 */
const ID_SOURCES: Readonly<Record<string, string>> = {
  create_or_update_task: "get_pending_tasks or get_dashboard_summary (the plan above)",
  create_or_update_milestone: "get_dashboard_summary (the plan above)",
  create_or_update_budget_item: "get_budget_summary",
  validate_document: "get_document_checklist (the documents above)",
  book_service: "get_specialist_services",
  request_specialist_quotes: "find_case_specialists",
  accept_specialist_quote: "get_quote_requests",
  ask_quote_adjustment: "get_quote_requests",
  withdraw_quote_request: "get_quote_requests",
};

/** One tool answer as the notes keep it: in short, only that it ran, or that a booking's state is to be read again. */
function noteFor(tool: string, result: string): string {
  // Quotes and deadlines change between turns: never told as they were.
  if (tool === "get_quote_requests") return "(lido; propostas e prazos mudam: chama get_quote_requests de novo antes de os afirmar)";
  if (NOTE_RAN_ONLY.has(tool)) return "(lido; os dados de agora estão acima)";
  // Bookings are not in the prompt, and they change: never told as they were, and no other member's name kept.
  if (tool === "get_booking_status") return "(lido; o estado pode ter mudado: chama get_booking_status de novo antes de o afirmar)";
  return noteOf(result);
}

/** A tool answer cut for the notes at a comma — never in the middle of an id a later tool call may reuse. */
function noteOf(result: string): string {
  if (result.length <= TOOL_NOTE_ENTRY_MAX_CHARS) return result;
  const cut = result.lastIndexOf(",", TOOL_NOTE_ENTRY_MAX_CHARS - 1);
  return `${result.slice(0, cut > 0 ? cut : TOOL_NOTE_ENTRY_MAX_CHARS - 1)}…`;
}

/**
 * What this turn's tools answered, in short, to be stored with the answer: the next turns see it in the
 * prompt, so the model reuses ids and times it already has (fewer tool rounds) and never takes back what
 * it said from them (2026-10-25). The changes come first, then the newest answers — in a booking the
 * free times come last and matter most — and whatever does not fit is left out, never the rest.
 *
 * Every change is kept. In full it carries its card's summary and its exact arguments: a newer proposal
 * for the same target takes the card's place on the page, and repeats them only if the model has them.
 * When the full lines do not all fit, the later ones keep only what names them — the tool, and the
 * document a validation was for — so a validation is never proposed again for want of room (review,
 * 2026-10-25). `documents`: the member's documents as the turn read them (the review of each file).
 */
export function toolNotesOf(state: ToolLoopState, documents: ReadonlyArray<DiscoveryDocument> = []): string | null {
  // The registry's own names: never a string the model sent, which then rode in later prompts.
  const name = (tool: string) => (findTool(tool) ? tool : "unknown");
  const changes = state.proposals.map(({ tool, summary, args }) => {
    const head = `- ${name(tool)}${PROPOSAL_NOTE_MARK}${proposalNoteLabel(tool, args, documents)}`;
    return { full: `${head}; pode já ter sido confirmada, recusada ou ter expirado): ${JSON.stringify(summary)}; argumentos ${JSON.stringify(args)}`, short: `${head})` };
  });
  let notes = "";
  const add = (line: string) => { notes += (notes ? "\n" : "") + line; };
  // The room the short lines of the changes still to come need.
  let reserved = changes.reduce((sum, change) => sum + change.short.length + 1, 0);
  for (const { full, short } of changes) {
    reserved -= short.length + 1;
    // Even short, the changes stay under the Durable Object's own bound, which would cut a line.
    if (notes.length + full.length + 1 + reserved <= TOOL_NOTES_TOTAL_MAX_CHARS) add(full);
    else if (notes.length + short.length + 1 <= TOOL_NOTES_MAX_CHARS) add(short);
  }
  if (state.proposals.length === 0) {
    const invented = latestFakeToolClaimFromText(state.toollessProse);
    if (invented) {
      const line = inventedClaimToolNote(invented);
      if (notes.length + line.length + 1 <= TOOL_NOTES_TOTAL_MAX_CHARS) add(line);
    }
  }
  for (const line of [...state.toolResults].reverse().map(({ tool, result }) => `- ${name(tool)}: ${noteFor(tool, result)}`)) {
    if (notes.length + line.length + 1 <= TOOL_NOTES_TOTAL_MAX_CHARS) add(line);
  }
  return notes || null;
}

/** How many tool rounds a turn may run: never more than MAX_TOOL_ROUNDS, however the deps ask. */
export function toolRoundLimit(d: Pick<ToolRoundsDeps, "maxRounds">): number {
  return Math.max(0, Math.min(d.maxRounds ?? MAX_TOOL_ROUNDS, MAX_TOOL_ROUNDS));
}

/**
 * The most all the model calls of a tool turn may write together: what the turn reserves, and what
 * runToolRounds keeps its calls to (OutputBudget). The first round may itself be the answer (most
 * turns need no tool), so it has an answer's room; when it asked for tools instead, the answer still
 * needs that room after it. A first round that wrote a text and then asked for tools is counted at its
 * whole room (its own usage is not known when its tools run), and the round after it is most often the
 * answer: it has an answer's room too. Every other round has a tool round's room. With MAX_TOOL_ROUNDS
 * this is 14 336 — under ai_settings.max_output_tokens (16 384 by default), above which ai_begin_turn
 * refuses the hold and the turn could not start.
 */
export function toolTurnOutputTokens(maxRounds: number): number {
  const rounds = Math.max(0, maxRounds);
  return (Math.min(rounds, 2) + 1) * TURN_MAX_OUTPUT_TOKENS + Math.max(0, rounds - 2) * TOOL_ROUND_MAX_TOKENS;
}

/**
 * What a tool turn holds before it runs. Most turns use one round (or two); multiplying by every
 * allowed round made a hold of ~18 credits while the UI showed a wallet of 9 and refused the turn.
 * Reserve for two prompt re-reads plus tool results — enough for a normal tool loop; settlement
 * still refunds unused units.
 */
export function toolTurnReservation(basePromptChars: number, maxRounds: number, modelId: string): BeginTurnInput {
  const rereads = Math.min(Math.max(1, maxRounds), 2);
  return {
    feature: "glm_chat",
    modelId,
    estimatedInputTokens: Math.ceil(basePromptChars / RESERVE_CHARS_PER_TOKEN) * rereads + TOOL_RESULTS_TOKEN_ALLOWANCE,
    maxOutputTokens: toolTurnOutputTokens(maxRounds),
  };
}

/**
 * What the model calls of one tool turn may still write: the output room of its hold, less what its
 * rounds wrote — or, when a provider did not say, the most they were allowed to. Shared by the turn's
 * rounds and every continuation, so the answer's own call always finds the room it needs: the
 * settlement charges at most the hold, and a call sent with more room than the hold has left would
 * write the rest for free.
 */
export interface OutputBudget {
  remaining: number;
}

/**
 * The output room of the round about to run, or null when the hold has none left for a round. The
 * answer's room is always kept, and so is a tool round's for each later round this turn still allows
 * (`laterRounds`); the round gets the rest — at least a tool round's room (enough for its arguments)
 * and at most an answer's, since a streamed round may turn out to be the answer. While every call keeps
 * to the room it was given, every round the turn allows can run.
 */
export function roundRoom(budget: OutputBudget, laterRounds: number): number | null {
  const spare = budget.remaining - TURN_MAX_OUTPUT_TOKENS;
  if (spare < TOOL_ROUND_MAX_TOKENS) return null;
  return Math.min(TURN_MAX_OUTPUT_TOKENS, Math.max(TOOL_ROUND_MAX_TOKENS, spare - Math.max(0, laterRounds) * TOOL_ROUND_MAX_TOKENS));
}

/** What a finished round wrote, for the budget: the provider's own count, or the room it had when there is none. */
function roundOutput(usage: ToolRound["usage"], room: number): number {
  const written = usage?.outputTokens;
  return typeof written === "number" && Number.isFinite(written) && written >= 0 ? written : room;
}

export interface ToolLoopResult {
  /** The model answered at once, without tools: that text is streamed as it is (one call, not two). */
  direct: { text: string; usage: ToolRound["usage"] } | null;
  /** A streamed round ended in the model's answer: this is the answer's stream (see StreamedRound). */
  streamed: Response | null;
  /** The model that wrote `streamed`, when the round says (it is settled at that model's price). */
  streamedModel?: string;
  /** Tokens the rounds spent before the answer streams; settled with it. */
  extra: { inputTokens: number; outputTokens: number };
  /** The tool model could not be reached: the answer is written without any tool this turn. */
  toolsUnavailable: boolean;
}

/**
 * The tool rounds: the model is asked — without streaming — what it needs, with the tool list.
 * Every read tool it calls runs as the member and its answer joins `state`; every write tool
 * becomes a proposal. `conversation()` is read again each round, so the prompt carries what the
 * rounds before it collected. A provider that cannot do tools ends the loop, never the turn.
 */
export async function runToolRounds(input: {
  conversation: () => ModelMessage[];
  tools: ReturnType<typeof toolsForModel>;
  maxRounds: number;
  deps: ToolRoundsDeps;
  state: ToolLoopState;
  /**
   * Whether a round-0 text answer may be streamed as it is (default). A round answers in at most
   * TOOL_ROUND_MAX_TOKENS, which cuts a long answer (the discovery chat's final plan): the panel
   * chat turns it off and lets the streamed call write the answer in full.
   */
  allowDirect?: boolean;
  /** The turn's cancellation (the member left, or the answer never started in time): no further round. */
  signal?: AbortSignal;
  /**
   * The answer written from the tools' results when a streamed answer asked for tools after its text
   * and no round is left to write it (the turn's own answer call). Absent: such calls are not run.
   */
  finalAnswer?: (after: ModelMessage[]) => Promise<TurnModelCall>;
  /**
   * Where the rounds' tokens are added. A continuation passes its turn's own record, so rounds that
   * run while the answer streams — at any depth — are settled with it.
   */
  extra?: { inputTokens: number; outputTokens: number };
  /**
   * What the turn's calls may still write (OutputBudget). A continuation passes its turn's own, so
   * the rounds that run while the answer streams keep to the same hold. Absent: a new turn's, sized
   * as toolTurnReservation reserves it for `maxRounds`.
   */
  budget?: OutputBudget;
  /** The tools this turn offers (the member's registry by default). */
  catalog?: ToolCatalog;
}): Promise<ToolLoopResult> {
  const { deps, state, signal } = input;
  const allowDirect = input.allowDirect !== false;
  const extra = input.extra ?? { inputTokens: 0, outputTokens: 0 };
  const budget = input.budget ?? { remaining: toolTurnOutputTokens(input.maxRounds) };
  const catalog = input.catalog ?? MEMBER_TOOL_CATALOG;
  let direct: ToolLoopResult["direct"] = null;
  // A turn that is cancelled waits for no tool: what its rounds spent is settled at once
  // (runAssistantTurn waits only briefly for a cancelled call), and an answer read too late is dropped.
  const cancelled = signal
    ? new Promise<null>((resolve) => {
      if (signal.aborted) resolve(null);
      else signal.addEventListener("abort", () => resolve(null), { once: true });
    })
    : null;

  // The round's calls run together — each is a read, or a proposal that writes nothing — each
  // bounded by TOOL_TIMEOUT_MS; their answers join the prompt in the order the model asked.
  // Answers how many brought something new: all but the changes it had already proposed.
  const runCalls = async (requested: ModelToolCall[]): Promise<number> => {
    const calls = requested.slice(0, 6);
    // A read that already answered in this turn, asked again with the same arguments, is not run again:
    // four get_service_slots in one answer used up every round and the booking card never came
    // (2026-10-25). One that failed may be tried again.
    const keys = calls.map((call) => readKey(call, catalog));
    const repeated = keys.map((key, index) => key !== null && (state.reads.has(key) || keys.indexOf(key) < index));
    const running = Promise.all(calls.map((call, index) => (repeated[index] ? null : runToolCall(call, deps))));
    const outcomes = cancelled ? await Promise.race([running, cancelled]) : await running;
    if (outcomes === null) return 0;
    let fresh = 0;
    for (const [index, call] of calls.entries()) {
      const outcome = outcomes[index];
      if (outcome === null) {
        console.log(JSON.stringify({ event: "ai_tool_outcome", tool: call.name, status: "repeated" }));
        state.toolResults.push({ tool: call.name, result: boundedJson({ status: "already_answered_in_this_answer", note: "You called this already in this answer, with the same arguments: its result is above. Use it and go on — for a time the member chose, call book_service now." }) });
        continue;
      }
      // Which tool ran and how it ended — never its arguments or its answer: what a turn did is then
      // read from the logs instead of guessed from the model's words (2026-10-24).
      const bookable = outcome !== "invalid_arguments" && outcome.status === "ok" && outcome.result && typeof outcome.result === "object"
        ? (outcome.result as { bookable?: unknown }).bookable
        : undefined;
      console.log(JSON.stringify({
        event: "ai_tool_outcome",
        // The registry's own name, never whatever string the model sent.
        tool: catalog.find(call.name) ? call.name : "unknown",
        status: outcome === "invalid_arguments" ? "invalid_arguments" : outcome.status,
        ...(outcome !== "invalid_arguments" && "code" in outcome && outcome.code ? { code: outcome.code } : {}),
        ...(typeof bookable === "boolean" ? { bookable } : {}),
      }));
      if (outcome === "invalid_arguments") {
        fresh += 1;
        state.toolResults.push({ tool: call.name, result: boundedJson({ error: "invalid_arguments" }) });
        continue;
      }
      if (outcome.status === "confirmation_required") {
        // One card per change, and no change lost (src/lib/panfiloProposals.ts). Asked again for a change
        // it had proposed — the same, or part of it — the model showed the member the same card three
        // times (2026-10-25): that card stands, and the model is told so. A correction takes the card's
        // place; a different change to the same task gets a card of its own.
        const target = proposalTarget(outcome.name, outcome.args, catalog);
        const sameTarget = state.proposals.filter((p) => p.tool === outcome.name && proposalTarget(p.tool, p.args, catalog) === target);
        // Related by what the model asked for: a default the tool made explicit in the arguments it signs
        // (a booking's mode) is no correction of a card that says otherwise (review, 2026-10-25).
        const sent = sentKeys(call);
        const asked = Object.fromEntries(Object.entries(outcome.args).filter(([key]) => sent.has(key)));
        const covering = sameTarget.find((p) => proposalRelation(p.tool, p.args, asked) === "covered");
        if (covering) {
          state.toolResults.push({ tool: outcome.name, result: boundedJson({ status: "already_awaiting_user_confirmation", summary: covering.summary, note: "This change is already on the member's screen as a card: do not ask for it again." }) });
          continue;
        }
        // Every card it supersedes goes, not only the first: the newer one takes the first one's place.
        const replaced = sameTarget.filter((p) => proposalRelation(p.tool, p.args, asked) === "replace");
        const proposal: ToolProposal = { tool: outcome.name, summary: outcome.summary, args: outcome.args, token: outcome.token, expiresAt: outcome.expiresAt, ...(outcome.preview ? { preview: outcome.preview } : {}) };
        if (replaced.length > 0) {
          state.proposals[state.proposals.indexOf(replaced[0])] = proposal;
          state.proposals = state.proposals.filter((p) => !replaced.includes(p));
        } else {
          state.proposals.push(proposal);
        }
        state.toolResults.push({ tool: outcome.name, result: boundedJson({
          status: "awaiting_user_confirmation",
          summary: outcome.summary,
          ...(replaced.length > 0 ? { note: "This card replaces the one you proposed for the same change earlier in this answer." } : {}),
          ...(outcome.preview ? { details: previewFacts(outcome.preview) } : {}),
        }) });
      } else if (outcome.status === "ok") {
        const key = keys[index];
        if (key !== null) state.reads.add(key);
        state.items.push(...platformItemsFromToolResult(outcome.name, outcome.result));
        // The model reads a tool's projection when it has one (a specialist's words never do); the page gets the whole result through /api/ai/tools/run.
        const tool = catalog.find(outcome.name);
        state.toolResults.push({ tool: outcome.name, result: boundedJson(tool?.forModel ? tool.forModel(outcome.result) : outcome.result) });
      } else {
        // The message is the member's (they read it on a card too); where to find a right id is the model's.
        const source = outcome.code === "not_found" ? ID_SOURCES[outcome.name ?? call.name] : undefined;
        state.toolResults.push({ tool: outcome.name ?? call.name, result: boundedJson({ status: outcome.status, code: outcome.code, message: outcome.message, ...(source ? { hint: `That id is not the member's: use one ${source} returned, exactly as it came.` } : {}) }) });
      }
      fresh += 1;
    }
    return fresh;
  };

  /**
   * The answer after a streamed text that ended asking for tools: the tools run, then the rounds left
   * (or the answer call) write on. `room`: the output room the streamed call that wrote the text had.
   */
  const continuationAfter = (round: number, room: number): ContinueAfter | undefined => {
    const finalAnswer = input.finalAnswer;
    if (!finalAnswer) return undefined;
    return async ({ calls, text }) => {
      if (signal?.aborted) return null;
      console.log(JSON.stringify({ event: "ai_tool_after_text", round, tools: calls.length }));
      const fresh = await runCalls(calls);
      // Nothing new came back (changes it had already proposed, reads it already had): the text the
      // member read is the whole answer, and a continuation would only write it again — unless there
      // is no text, when stopping here would leave the member with an empty answer.
      if (signal?.aborted || (fresh === 0 && text.trim())) return null;
      // The stream that wrote the text is settled from its own usage, which is not known yet: the calls
      // that follow keep to what the hold has left once that stream used all the room it was given.
      budget.remaining -= room;
      // The member already read that text: the model goes on from it instead of starting over.
      const after: ModelMessage[] = text.trim() ? [{ role: "assistant", content: text }] : [];
      const rest = await runToolRounds({
        ...input,
        conversation: () => [...input.conversation(), ...after],
        maxRounds: input.maxRounds - round - 1,
        allowDirect: false,
        finalAnswer: (more) => finalAnswer([...after, ...more]),
        extra,
        budget,
      });
      if (rest.streamed) return rest.streamed;
      if (signal?.aborted) return null;
      const final = await finalAnswer(after);
      return final.upstream;
    };
  };

  let unreachable = false;
  for (let round = 0; round < input.maxRounds; round += 1) {
    if (signal?.aborted) break;
    const room = roundRoom(budget, input.maxRounds - round - 1);
    if (room === null) {
      // Earlier calls wrote more than the room they were given: what the hold has left is the answer's.
      console.warn(JSON.stringify({ event: "ai_tool_round_budget_spent", round }));
      break;
    }
    let answer: ToolRound | null = null;
    // The most the call that answers this round was allowed to write.
    let allowed = TOOL_ROUND_MAX_TOKENS;
    if (deps.streamRound) {
      let streamed: StreamedRound;
      try {
        streamed = await deps.streamRound({ conversation: input.conversation(), tools: input.tools, maxTokens: room, signal, continueAfter: continuationAfter(round, room) });
      } catch {
        streamed = { kind: "unavailable", reason: "outage" };
      }
      if (streamed.kind === "answer") {
        // allowDirect false without a continuation: drop a tool-less stream and run a plain tool
        // round so a confirmation card can be minted (Business unit path, 2026-11-10).
        // When finalAnswer is set (Social panel), keep the stream — continueAfter may still call
        // tools after the text, and remint/scrub catch narrated "[tool → card]" prose.
        if (allowDirect || state.toolResults.length > 0 || state.proposals.length > 0 || input.finalAnswer) {
          return { direct: null, streamed: streamed.upstream, ...(streamed.model ? { streamedModel: streamed.model } : {}), extra, toolsUnavailable: false };
        }
        console.warn(JSON.stringify({ event: "ai_tool_stream_answer_ignored", round, reason: "allow_direct_false_no_tools" }));
        try {
          await streamed.upstream.body?.cancel();
        } catch {
          /* already closed */
        }
      } else if (streamed.kind === "round") {
        answer = streamed.round;
        allowed = room;
      } else if (streamed.reason === "outage") {
        console.warn(JSON.stringify({ event: "ai_tool_stream_outage", round }));
        unreachable = true;
        break;
      }
    }
    if (!answer) {
      try {
        answer = await deps.callModelWithTools({ conversation: input.conversation(), tools: input.tools, maxTokens: TOOL_ROUND_MAX_TOKENS, signal });
      } catch {
        answer = { ok: false, calls: [], text: null, usage: null };
      }
    }
    budget.remaining -= roundOutput(answer.usage, allowed);
    if (answer.usage) {
      extra.inputTokens += answer.usage.inputTokens;
      extra.outputTokens += answer.usage.outputTokens;
    }
    if (!answer.ok) {
      console.warn(JSON.stringify({ event: "ai_tool_round_unavailable", round }));
      unreachable = true;
      break;
    }
    if (answer.calls.length === 0) {
      // Keep invented "[tool → …] card sent" prose for remint/forced recovery (scrubbed before display).
      if (answer.text && answer.text.trim() && !state.toollessProse) state.toollessProse = answer.text;
      // Answered without tools: with no tool result to fold in, stream exactly that text.
      if (allowDirect && round === 0 && state.toolResults.length === 0 && state.proposals.length === 0 && answer.text && answer.text.trim()) {
        direct = { text: answer.text, usage: answer.usage };
        extra.inputTokens -= answer.usage?.inputTokens ?? 0;
        extra.outputTokens -= answer.usage?.outputTokens ?? 0;
      }
      break;
    }
    await runCalls(answer.calls);
  }
  // Only a turn the tools gave nothing to: one whose earlier rounds ran is answered from their results.
  return { direct, streamed: null, extra, toolsUnavailable: unreachable && state.toolResults.length === 0 };
}

/**
 * The model call of a tool turn once its rounds ran: the proposals go to the browser before the
 * answer, and the answer is either the text the model already gave or one more streamed call
 * whose prompt (`finalCall`) carries the tool results and the proposals.
 */
export async function completeToolTurn(input: {
  loop: ToolLoopResult;
  state: ToolLoopState;
  modelId: string;
  finalCall: () => Promise<TurnModelCall>;
  /** The tools this turn offered (the member's registry by default). */
  catalog?: ToolCatalog;
}): Promise<TurnModelCall> {
  const { loop, state } = input;
  const catalog = input.catalog ?? MEMBER_TOOL_CATALOG;
  console.log(JSON.stringify({ event: "ai_tool_turn", tools: state.toolResults.length, proposals: state.proposals.length, direct: loop.direct !== null, streamed: loop.streamed !== null }));
  // `target`: the browser keeps one card per change across answers too (the newest replaces the older).
  const proposalsEvent = (proposals: ToolProposal[]) => ({ type: "proposals", items: proposalItemsOf(proposals, catalog) });
  const events = state.proposals.length > 0 ? [proposalsEvent(state.proposals)] : [];
  // A streamed round ended in the model's answer: its own tokens (read from the stream) are settled
  // with those of the rounds before it, and any change it proposed along the way reaches the
  // browser before the first word. `loop.extra` is the rounds' own record, so what a continuation
  // spends (tools asked for after the text) is settled too; what it proposes follows the answer.
  if (loop.streamed) {
    // By token: a card the continuation replaced (src/lib/panfiloProposals.ts) is new to the page too.
    const sent = new Set(state.proposals.map((proposal) => proposal.token));
    const lateEvents = () => {
      const late = state.proposals.filter((proposal) => !sent.has(proposal.token));
      return late.length > 0 ? [proposalsEvent(late)] : [];
    };
    return { upstream: loop.streamed, stage: "tools:streamed", modelId: loop.streamedModel ?? input.modelId, events, lateEvents, extraUsage: loop.extra };
  }
  if (loop.direct) {
    return { upstream: syntheticUpstream(loop.direct.text, loop.direct.usage), stage: "tools:direct", modelId: input.modelId, events, extraUsage: loop.extra };
  }
  const final = await input.finalCall();
  return { ...final, events, extraUsage: loop.extra };
}

export function dashboardPlan(input: { language: string; now: string }, d: DashboardPlanDeps): TurnPlan {
  const dashboardPromise = d.loadDashboard().catch(() => null);
  const brainPromise = d.loadBrain().catch(() => null);
  const maxRounds = toolRoundLimit(d);
  return {
    assistant: "discovery",
    kind: "dashboard",
    opening: getDashboardOpening(input.language),
    historyLimit: 30,
    loadLegacy: async () => [],
    prepare: async (history, message) => {
      const [dashboard, allBrain] = await Promise.all([dashboardPromise, brainPromise]);
      if (!allBrain) return d.error(503, "O assistente de IA está temporariamente indisponível.");
      const brain = brainForPrompt(allBrain, "dashboard");
      const bounded = d.boundHistory([...cleanHistory(history), { role: "user", content: message }]);
      if (bounded.length === 0 || bounded[bounded.length - 1].role !== "user") return d.error(400, "Mensagem inválida.");

      const state = newToolLoopState();
      const system = () => withServerSafetyRules(buildDashboardSystemPrompt({
        language: input.language,
        dashboard,
        brain,
        now: input.now,
        toolResults: state.toolResults,
        proposals: state.proposals.map(({ tool, summary, args }) => ({ tool, summary, args })),
      }));
      const conversation = (): ModelMessage[] => [{ role: "system", content: system() }, ...bounded];
      const basePromptChars = conversation().reduce((sum, m) => sum + m.content.length, 0);
      const tools = toolsForModel(TOOL_DEFINITIONS);
      const earlier = history.filter((m) => m.role === "assistant").map((m) => m.content);

      return {
        promptVersion: DASHBOARD_PROMPT_VERSION,
        reservation: toolTurnReservation(basePromptChars, maxRounds, d.modelId),
        promptChars: basePromptChars,
        onReserved: () => d.waitUntil(d.logBrainUsage(brain)),
        finalize: (text) => {
          const allowed = allowedPlatformLinks(state.items, earlier);
          const titles = knownItemTitles(state.items, earlier);
          return linkNamedItems(keepKnownPlatformLinks(text, allowed, titles), state.items, earlier);
        },
        proposals: () => {
          const items = proposalItemsOf(state.proposals);
          return items.length > 0 ? items : null;
        },
        call: async (signal): Promise<TurnModelCall> => {
          const loop = await runToolRounds({ conversation, tools, maxRounds, deps: d, state, signal });
          return completeToolTurn({
            loop,
            state,
            modelId: d.modelId,
            finalCall: () => d.callModel({ conversation: conversation(), maxTokens: TURN_MAX_OUTPUT_TOKENS, temperature: 0.4, signal }),
          });
        },
      } satisfies PreparedTurn;
    },
  };
}
