import type { BrainInstruction } from "../../src/lib/panfiloBrain";
import { DASHBOARD_PROMPT_VERSION, buildDashboardSystemPrompt, getDashboardOpening, type DashboardProposal, type DashboardToolResult } from "../../src/lib/panfiloDashboard";
import { allowedPlatformLinks, isPlatformItemLink, keepKnownPlatformLinks, knownItemTitles, type PlatformItem } from "../../src/lib/panfiloPlatform";
import { stripInternalContext } from "../../src/lib/panfiloText";
import type { TurnHistoryMessage } from "./assistant";
import { withServerSafetyRules } from "./safety";
import { TOOL_DEFINITIONS } from "./tools/registry";
import { toolsForModel, type ToolRunOutcome } from "./tools/executor";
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
 * The dashboard assistant: Panfilo.ai with typed tools (worker/ai/tools), as one v2 turn.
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
 */

export const MAX_TOOL_ROUNDS = 3;
/** A tool answer the model reads is bounded; the page gets the full result through /api/ai/tools/run. */
const TOOL_RESULT_MAX_CHARS = 3_500;
/** The reservation over-estimates the prompt; the settlement estimate does not. */
const RESERVE_CHARS_PER_TOKEN = 3;
/** Output tokens one tool round may use (arguments, or a short answer). */
const TOOL_ROUND_MAX_TOKENS = 1_024;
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

export interface DashboardPlanDeps extends TextModelDeps {
  loadDashboard: () => Promise<unknown>;
  loadBrain: () => Promise<BrainInstruction[] | null>;
  logBrainUsage: (included: ReadonlyArray<BrainInstruction>) => Promise<void>;
  waitUntil: (promise: Promise<unknown>) => void;
  /** One non-streaming call with the tools (the provider chain's journey model). */
  callModelWithTools: (input: { conversation: ModelMessage[]; tools: ReturnType<typeof toolsForModel>; maxTokens: number }) => Promise<ToolRound>;
  /** The executor, as the member: reads run, writes come back as confirmation_required. */
  runTool: (name: string, args: unknown) => Promise<ToolRunOutcome>;
  maxRounds?: number;
}

/** The items a tool answer carries, so the model may link them (jobs, accommodation, community groups). */
export function platformItemsFromToolResult(tool: string, result: unknown): PlatformItem[] {
  if (!result || typeof result !== "object") return [];
  const matches = (result as { matches?: unknown }).matches;
  if (!Array.isArray(matches)) return [];
  const kind = tool === "search_jobs" ? "job"
    : tool === "search_accommodation" ? "accommodation"
      : tool === "search_groups" ? "community_group"
        : tool === "search_specialists" || tool === "search_mentors" ? "specialist"
          : tool === "search_products" ? "product"
            : null;
  if (!kind) return [];
  return matches.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const { title, name, link } = row as { title?: unknown; name?: unknown; link?: unknown };
    // Jobs and listings have a title; a group has a name.
    const label = typeof title === "string" ? title : typeof name === "string" ? name : null;
    if (label === null || typeof link !== "string" || !isPlatformItemLink(link)) return [];
    return [{ kind, title: label, link, facts: [] }];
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

function cleanHistory(history: TurnHistoryMessage[]): TurnHistoryMessage[] {
  return history
    .map((m) => ({ role: m.role, content: stripInternalContext(m.content) }))
    .filter((m) => m.content.length > 0);
}

export function dashboardPlan(input: { language: string; now: string }, d: DashboardPlanDeps): TurnPlan {
  const dashboardPromise = d.loadDashboard().catch(() => null);
  const brainPromise = d.loadBrain().catch(() => null);
  const maxRounds = Math.max(0, Math.min(d.maxRounds ?? MAX_TOOL_ROUNDS, MAX_TOOL_ROUNDS));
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

      const toolResults: DashboardToolResult[] = [];
      const proposals: Array<DashboardProposal & { args: Record<string, unknown>; token: string; expiresAt: number }> = [];
      const items: PlatformItem[] = [];
      const system = () => withServerSafetyRules(buildDashboardSystemPrompt({
        language: input.language,
        dashboard,
        brain,
        now: input.now,
        toolResults,
        proposals: proposals.map(({ tool, summary }) => ({ tool, summary })),
      }));
      const conversation = (): ModelMessage[] => [{ role: "system", content: system() }, ...bounded];
      const basePromptChars = conversation().reduce((sum, m) => sum + m.content.length, 0);
      const tools = toolsForModel(TOOL_DEFINITIONS);
      const earlier = history.filter((m) => m.role === "assistant").map((m) => m.content);

      return {
        promptVersion: DASHBOARD_PROMPT_VERSION,
        reservation: {
          feature: "glm_chat",
          modelId: d.modelId,
          // Every round re-reads the prompt; the answers of the tools join the last one.
          estimatedInputTokens: Math.ceil(basePromptChars / RESERVE_CHARS_PER_TOKEN) * (maxRounds + 1) + TOOL_RESULTS_TOKEN_ALLOWANCE,
          maxOutputTokens: TURN_MAX_OUTPUT_TOKENS + maxRounds * TOOL_ROUND_MAX_TOKENS,
        },
        promptChars: basePromptChars,
        onReserved: () => d.waitUntil(d.logBrainUsage(brain)),
        finalize: (text) => {
          const allowed = allowedPlatformLinks(items, earlier);
          const titles = knownItemTitles(items, earlier);
          return keepKnownPlatformLinks(text, allowed, titles);
        },
        call: async (): Promise<TurnModelCall> => {
          const extra = { inputTokens: 0, outputTokens: 0 };
          let direct: { text: string; usage: ToolRound["usage"] } | null = null;
          for (let round = 0; round < maxRounds; round += 1) {
            let answer: ToolRound;
            try {
              answer = await d.callModelWithTools({ conversation: conversation(), tools, maxTokens: TOOL_ROUND_MAX_TOKENS });
            } catch {
              answer = { ok: false, calls: [], text: null, usage: null };
            }
            if (answer.usage) {
              extra.inputTokens += answer.usage.inputTokens;
              extra.outputTokens += answer.usage.outputTokens;
            }
            if (!answer.ok) {
              console.warn(JSON.stringify({ event: "ai_tool_round_unavailable", round }));
              break;
            }
            if (answer.calls.length === 0) {
              // Answered without tools: with no tool result to fold in, stream exactly that text.
              if (round === 0 && toolResults.length === 0 && proposals.length === 0 && answer.text && answer.text.trim()) {
                direct = { text: answer.text, usage: answer.usage };
                extra.inputTokens -= answer.usage?.inputTokens ?? 0;
                extra.outputTokens -= answer.usage?.outputTokens ?? 0;
              }
              break;
            }
            for (const call of answer.calls.slice(0, 6)) {
              const parsed = parseArguments(call.arguments);
              if (!parsed.ok) {
                toolResults.push({ tool: call.name, result: boundedJson({ error: "invalid_arguments" }) });
                continue;
              }
              const outcome = await d.runTool(call.name, parsed.value);
              if (outcome.status === "ok") {
                items.push(...platformItemsFromToolResult(outcome.name, outcome.result));
                toolResults.push({ tool: outcome.name, result: boundedJson(outcome.result) });
              } else if (outcome.status === "confirmation_required") {
                proposals.push({ tool: outcome.name, summary: outcome.summary, args: outcome.args, token: outcome.token, expiresAt: outcome.expiresAt });
                toolResults.push({ tool: outcome.name, result: boundedJson({ status: "awaiting_user_confirmation", summary: outcome.summary }) });
              } else {
                toolResults.push({ tool: outcome.name ?? call.name, result: boundedJson({ status: outcome.status, code: outcome.code, message: outcome.message }) });
              }
            }
          }
          console.log(JSON.stringify({ event: "ai_tool_turn", tools: toolResults.length, proposals: proposals.length, direct: direct !== null }));
          const events = proposals.length > 0
            ? [{ type: "proposals", items: proposals.map(({ tool, summary, args, token, expiresAt }) => ({ tool, summary, args, token, expiresAt })) }]
            : [];
          if (direct) {
            return { upstream: syntheticUpstream(direct.text, direct.usage), stage: "tools:direct", modelId: d.modelId, events, extraUsage: extra };
          }
          const final = await d.callModel({ conversation: conversation(), maxTokens: TURN_MAX_OUTPUT_TOKENS, temperature: 0.4 });
          return { ...final, events, extraUsage: extra };
        },
      } satisfies PreparedTurn;
    },
  };
}
