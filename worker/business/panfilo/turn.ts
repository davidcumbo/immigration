import { TURN_TOOL_NOTES, type TurnHistoryMessage } from "../../ai/assistant";
import { withServerSafetyRules } from "../../ai/safety";
import {
  completeToolTurn,
  newToolLoopState,
  runToolRounds,
  toolRoundLimit,
  toolTurnReservation,
  type ToolLoopState,
  type ToolRoundsDeps,
} from "../../ai/toolTurn";
import {
  MESSAGES,
  TURN_MAX_OUTPUT_TOKENS,
  cleanHistory,
  type ModelMessage,
  type PreparedTurn,
  type TextModelDeps,
  type TurnModelCall,
  type TurnPlan,
} from "../../ai/turn";
import { BUSINESS_PROMPT_VERSION, buildBusinessSystemPrompt, getBusinessOpening } from "./prompt";
import { BUSINESS_TOOL_CATALOG, businessToolsFor, businessToolsForModel, findBusinessTool, type BusinessProduct } from "./tools";

/**
 * One turn of Panfilo.ai for business (POST /api/biz/panfilo/turn), on the engine every Panfilo.ai
 * chat shares (worker/ai/turn.ts runAssistantTurn): the lock and the history in the member's own
 * object, the money reserved before the model runs and settled from the provider's counts — on the
 * ORGANIZATION's allowance (worker/business/panfilo/usage.ts) — and the same SSE protocol, so the
 * page draws it with the same chat (src/panfiloChat).
 *
 * Each member keeps one conversation per organization (kind biz_<organization>) in an object of their
 * own for business, apart from their journey chats: a business turn never takes the lock of a journey
 * turn, and a hold left by a dead turn is always given back to the ledger that holds it.
 *
 * Tools (worker/business/panfilo/tools.ts) run through the shared tool loop with Business's catalog:
 * reads as the member, the job draft only after the member confirms its card. With no product on
 * for the member, the turn is a plain streamed answer — one model call.
 */

/** Rounds of tools in one answer: a read or two, then a draft. Fewer than the journey chat's four. */
export const BUSINESS_MAX_TOOL_ROUNDS = 3;
/** The newest messages a business turn reads; the model itself sees fewer (boundHistory). */
export const BUSINESS_HISTORY_LIMIT = 40;
const RESERVE_CHARS_PER_TOKEN = 3;
const TOOL_NOTES_MAX_CHARS = 3_000;
const TOOL_NOTE_ENTRY_MAX_CHARS = 900;

/** The organization's conversation kind in the member's object (worker/ai/validation.ts: [a-z0-9_]{1,32}). */
export function businessConversationKind(orgId: string): string {
  return `biz_${orgId.replace(/-/g, "").toLowerCase().slice(0, 28)}`;
}

/** What business_panfilo_context() returned, as far as the turn needs to know. */
export interface BusinessContext {
  products_on?: Partial<Record<BusinessProduct, unknown>> | null;
  [key: string]: unknown;
}

export interface BusinessPlanDeps extends ToolRoundsDeps {
  modelId: string;
  callModel: TextModelDeps["callModel"];
  boundHistory: TextModelDeps["boundHistory"];
  error: (status: number, message: string) => Response;
  /** business_panfilo_context(), read by the route before the turn (it is also the access check). */
  context: BusinessContext;
}

/** The internal pages an answer may link: sections, and the items the data or the tools named. */
const SECTION_PATHS = new Set(["/", "/market", "/market/new", "/market/orders", "/jobs", "/jobs/new", "/talents", "/relocation", "/ads", "/plan", "/members", "/organization", "/partners", "/panfilo"]);
const ITEM_PATH = /\/(?:market|jobs|talents|relocation)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:\/edit)?/gi;
/** A Markdown link; its address may hold one level of parentheses (so "javascript:alert(1)" is read whole). */
const MARKDOWN_LINK = /\[([^\]\n]{1,300})\]\(((?:[^()\s]|\([^()\s]*\)){1,400})\)/g;

/** Every item path that appears in `sources` (the prompt with its tool results, earlier answers). */
export function knownBusinessPaths(sources: readonly string[]): Set<string> {
  const paths = new Set<string>();
  for (const source of sources) for (const match of source.matchAll(ITEM_PATH)) paths.add(match[0].toLowerCase());
  return paths;
}

/** An answer's links: the organization's own pages it may name stay; every other link becomes its words. */
export function keepBusinessLinks(text: string, known: ReadonlySet<string>): string {
  return text.replace(MARKDOWN_LINK, (whole, label: string, href: string) => (SECTION_PATHS.has(href) || known.has(href.toLowerCase()) ? whole : label));
}

/**
 * What this answer's tools did, in short, stored with it for the next turns: the cards proposed
 * first (so the model never proposes the same draft again as new), then the newest reads.
 */
export function businessToolNotes(state: ToolLoopState): string | null {
  const name = (tool: string) => (findBusinessTool(tool) ? tool : "unknown");
  const lines: string[] = state.proposals.map(({ tool, summary }) => `- ${name(tool)} (a card was shown; it may since have been confirmed, dismissed or have expired): ${JSON.stringify(summary)}`);
  for (const { tool, result } of [...state.toolResults].reverse()) {
    lines.push(`- ${name(tool)}: ${result.length <= TOOL_NOTE_ENTRY_MAX_CHARS ? result : `${result.slice(0, TOOL_NOTE_ENTRY_MAX_CHARS - 1)}…`}`);
  }
  let notes = "";
  for (const line of lines) {
    if (notes.length + line.length + 1 > TOOL_NOTES_MAX_CHARS) break;
    notes += (notes ? "\n" : "") + line;
  }
  return notes || null;
}

export function businessPanfiloPlan(input: { language: string; now: string; orgId: string }, d: BusinessPlanDeps): TurnPlan {
  const offered = businessToolsFor(d.context.products_on);
  const modelTools = businessToolsForModel(offered);
  const toolNames = offered.map((tool) => tool.name);
  const maxRounds = Math.min(toolRoundLimit(d), BUSINESS_MAX_TOOL_ROUNDS);
  return {
    assistant: "business",
    kind: businessConversationKind(input.orgId),
    opening: getBusinessOpening(input.language),
    historyLimit: BUSINESS_HISTORY_LIMIT,
    // A new chat: nothing from before v2 to bring in.
    loadLegacy: async () => [],
    prepare: async (history: TurnHistoryMessage[], message: string) => {
      const bounded = d.boundHistory([...cleanHistory(history), { role: "user", content: message }]);
      if (bounded.length === 0 || bounded[bounded.length - 1].role !== "user") return d.error(400, MESSAGES.invalid);

      const loop = newToolLoopState();
      let toolsUnavailable = false;
      const earlierToolNotes = history.filter((m) => m.role === "assistant").slice(-TURN_TOOL_NOTES).flatMap((m) => (m.toolNotes ? [m.toolNotes] : []));
      const system = (withTools: boolean) => withServerSafetyRules(buildBusinessSystemPrompt({
        language: input.language,
        now: input.now,
        context: d.context,
        withTools,
        toolNames,
        toolResults: loop.toolResults,
        proposals: loop.proposals.map(({ tool, summary }) => ({ tool, summary })),
        earlierToolNotes,
        toolsUnavailable,
      }));
      const conversation = (withTools: boolean): ModelMessage[] => [{ role: "system", content: system(withTools) }, ...bounded];
      const basePromptChars = conversation(offered.length > 0).reduce((sum, m) => sum + m.content.length, 0);
      const earlierAnswers = history.filter((m) => m.role === "assistant").map((m) => m.content);

      return {
        promptVersion: BUSINESS_PROMPT_VERSION,
        reservation: offered.length > 0
          ? toolTurnReservation(basePromptChars, maxRounds, d.modelId)
          : { feature: "glm_chat", modelId: d.modelId, estimatedInputTokens: Math.ceil(basePromptChars / RESERVE_CHARS_PER_TOKEN), maxOutputTokens: TURN_MAX_OUTPUT_TOKENS },
        promptChars: basePromptChars,
        toolNotes: () => businessToolNotes(loop),
        // Only links to the organization's own pages that the data, the tools or an earlier answer named.
        finalize: (text) => {
          const kept = keepBusinessLinks(text, knownBusinessPaths([system(false), ...earlierAnswers]));
          if (kept !== text) console.warn(JSON.stringify({ event: "business_panfilo_link_removed" }));
          return kept;
        },
        call: async (signal): Promise<TurnModelCall> => {
          const answerCall = (after: ModelMessage[]) => d.callModel({ conversation: [...conversation(false), ...after], maxTokens: TURN_MAX_OUTPUT_TOKENS, temperature: 0.4, signal });
          if (offered.length === 0 || maxRounds === 0) return answerCall([]);
          const rounds = await runToolRounds({
            conversation: () => conversation(true),
            tools: modelTools,
            maxRounds,
            deps: d,
            state: loop,
            allowDirect: false,
            signal,
            finalAnswer: answerCall,
            catalog: BUSINESS_TOOL_CATALOG,
          });
          toolsUnavailable = rounds.toolsUnavailable;
          return completeToolTurn({ loop: rounds, state: loop, modelId: d.modelId, finalCall: () => answerCall([]), catalog: BUSINESS_TOOL_CATALOG });
        },
      } satisfies PreparedTurn;
    },
  };
}
