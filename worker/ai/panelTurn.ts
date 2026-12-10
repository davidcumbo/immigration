import { getDiscoveryOpening } from "../../src/lib/panfiloDiscovery";
import { ensureUsefulCvAnswer, stripCvLoadingNarration } from "../../src/lib/panfiloCvProtocol";
import { PANEL_PROMPT_VERSION, buildPanelSystemPrompt, getPanelOpening, linksReservations, reservationsNote, stripNegotiationArtifacts } from "../../src/lib/panfiloDashboard";
import {
  EMPTY_PLATFORM_FINDING,
  allowedPlatformLinks,
  keepKnownPlatformLinks,
  knownItemTitles,
  linkNamedItems,
} from "../../src/lib/panfiloPlatform";
import { scrubFakeToolProse, scrubUnmintedCardClaims } from "../../src/lib/panfiloProposals";
import {
  expectsMintedConfirmationCard,
  latestFakeToolClaimFromHistory,
  latestFakeToolClaimFromText,
  remintProposalIfNeeded,
} from "./remintProposal";
import { TURN_TOOL_NOTES, type TurnHistoryMessage } from "./assistant";
import { withServerSafetyRules } from "./safety";
import { PANFILO_TOOL_NAMES, TOOL_DEFINITIONS } from "./tools/registry";
import { toolsForModel } from "./tools/executor";
import {
  completeToolTurn,
  newToolLoopState,
  runToolRounds,
  proposalItemsOf,
  toolNotesOf,
  toolRoundLimit,
  toolTurnReservation,
  type ToolRoundsDeps,
} from "./toolTurn";
import {
  DISCOVERY_HEAD_LIMIT,
  DISCOVERY_HISTORY_LIMIT,
  MESSAGES,
  TURN_MAX_OUTPUT_TOKENS,
  brainForPrompt,
  cleanHistory,
  syntheticUpstream,
  userMessagesOf,
  type DiscoveryPlanDeps,
  type ModelMessage,
  type PreparedTurn,
  type TurnModelCall,
  type TurnPlan,
} from "./turn";
import {
  filterToolsForSpecialist,
  withSpecialistFocusPrompt,
  type SpecialistResolution,
} from "../../src/lib/panfiloSpecialists";

/**
 * How many of the newest answers' proposals hold a document's validation card back: one proposed
 * further back, never confirmed, is proposed again.
 */
export const PROPOSAL_LOOKBACK_ANSWERS = 10;

/**
 * The Painel de Viagem chat: the ONE general Panfilo.ai of the panel, as one v2 turn.
 *
 * It is the discovery conversation (assistant "discovery", the Início chat) with everything the
 * Relocação tab's own assistant had — so the panel has two chats, this and the interview
 * simulator, and no third:
 *   - the discovery protocol is untouched: the guided questions, the profile fields it asks for
 *     and records, the documents it adds to the Documentos tab, the final plan;
 *   - the plan's typed tools (worker/ai/tools): it reads the real plan, searches jobs, community
 *     groups, specialists, accommodation, products, schools and mentors, and proposes changes —
 *     which wait for the member's confirmation on a card in the conversation, never made on the
 *     model's say-so (worker/ai/toolTurn.ts);
 *   - the plan as the dashboard reads it, in the prompt, and what the platform has for what the
 *     member said (the same lookup the discovery chat always had).
 *
 * A member who is still exploring (journey_profiles.planning_stage = "exploring") gets exactly
 * the discovery chat's opening and opening check; a member with a plan gets the plan assistant's
 * opening and no check.
 *
 * HOW A TURN RUNS. Every call is STREAMED with the tools offered (worker/ai/toolStream.ts): when
 * the model simply answers — nearly every turn — the member watches it being written, in one call,
 * as before the tools existed. When it asks for tools the turn runs them (up to MAX_TOOL_ROUNDS),
 * and the next streamed call, which carries their results, writes the answer. A provider that
 * cannot do tools leaves the model with the plan's state alone: the answer is still written.
 */

export interface PanelPlanDeps extends DiscoveryPlanDeps, ToolRoundsDeps {
  /** relocation_dashboard_v1() as the member (null when it cannot be read: the chat still answers). */
  loadDashboard: () => Promise<unknown>;
}

/** The member is still choosing a destination: the discovery chat as it always was. */
function isExploring(profile: Record<string, unknown> | null | undefined): boolean {
  // Without the profile the turn does not run (prepare answers 503), and the opening of a
  // conversation about to be created is the discovery chat's own, as it has always been.
  return !profile || profile.planning_stage === "exploring";
}

/** `now`: the user's date and time as the prompt shows it (formatPromptNow in panfiloText.ts). */
export async function panelPlan(
  input: { language: string; now: string; specialist?: SpecialistResolution | null },
  d: PanelPlanDeps,
): Promise<TurnPlan> {
  // Both start now, in parallel; the state decides the opening, so it is awaited here, the plan's
  // state only in prepare().
  const statePromise = d.loadState().catch(() => null);
  const dashboardPromise = d.loadDashboard().catch(() => null);
  const firstState = await statePromise;
  const maxRounds = toolRoundLimit(d);
  return {
    assistant: "discovery",
    kind: "discovery",
    opening: isExploring(firstState?.profile) ? getDiscoveryOpening(input.language) : getPanelOpening(input.language),
    historyLimit: DISCOVERY_HISTORY_LIMIT,
    headLimit: DISCOVERY_HEAD_LIMIT,
    loadLegacy: d.loadLegacy,
    prepare: async (history, message, head) => {
      // What the platform has for what the user said is looked up from their own messages —
      // never from the profile — while the profile, documents, brain and plan finish loading.
      const [state, dashboard, platform] = await Promise.all([
        statePromise,
        dashboardPromise,
        d.findPlatform(userMessagesOf([...head, ...history], message)).catch(() => EMPTY_PLATFORM_FINDING),
      ]);
      if (!state) return d.error(503, MESSAGES.unavailable);
      // The state lines (understanding check) read the opening too; the model gets the newest messages.
      const conversation: TurnHistoryMessage[] = [...head, ...history, { role: "user", content: message }];
      const brain = brainForPrompt(state.brain, "discovery");
      const hasPlan = !isExploring(state.profile);

      const bounded = d.boundHistory([...cleanHistory(history), { role: "user", content: message }]);
      if (bounded.length === 0 || bounded[bounded.length - 1].role !== "user") return d.error(400, MESSAGES.invalid);

      const loop = newToolLoopState();
      let toolsUnavailable = false;
      // What the tools answered for the last answers, newest last (an answer without tools has none).
      const earlierToolResults = history.filter((m) => m.role === "assistant").slice(-TURN_TOOL_NOTES).flatMap((m) => (m.toolNotes ? [m.toolNotes] : []));
      // The newest answers' proposals (older answers keep only those lines, worker/ai/assistant.ts): a
      // validation card the member dismissed is not asked for again in every third answer — and one
      // ignored, or lost with a reload, comes back after PROPOSAL_LOOKBACK_ANSWERS.
      const proposalNotes = history.filter((m) => m.role === "assistant").slice(-PROPOSAL_LOOKBACK_ANSWERS).flatMap((m) => (m.toolNotes ? [m.toolNotes] : []));
      // withTools false: the answer call, which offers no tools, is never asked for a card.
      const system = (withTools = true) => {
        const base = withServerSafetyRules(buildPanelSystemPrompt({
          toolsUnavailable,
          withTools,
          earlierToolResults,
          proposalNotes,
          proposedDocumentIds: loop.proposals.flatMap((p) => (p.tool === "validate_document" && typeof p.args.document_id === "string" ? [p.args.document_id] : [])),
          language: input.language,
          conversation,
          profile: state.profile,
          documents: state.documents,
          platform,
          brain,
          now: input.now,
          dashboard,
          hasPlan,
          toolResults: loop.toolResults,
          proposals: loop.proposals.map(({ tool, summary, args }) => ({ tool, summary, args })),
        }));
        // R0: identity when specialist is null / flags off — prompts stay bit-compatible.
        return input.specialist?.specialist
          ? withSpecialistFocusPrompt(base, input.specialist)
          : base;
      };
      const turnConversation = (withTools = true): ModelMessage[] => [{ role: "system", content: system(withTools) }, ...bounded];
      const basePromptChars = turnConversation().reduce((sum, m) => sum + m.content.length, 0);
      // Prefer specialist tool subset when active; identity (full catalogue) when null / fail-open.
      const tools = toolsForModel(
        filterToolsForSpecialist(TOOL_DEFINITIONS, input.specialist?.specialist ?? null),
      );
      const earlier = [...head, ...history].filter((m) => m.role === "assistant").map((m) => m.content);

      return {
        promptVersion: PANEL_PROMPT_VERSION,
        reservation: toolTurnReservation(basePromptChars, maxRounds, d.modelId),
        promptChars: basePromptChars,
        onReserved: () => d.waitUntil(d.logBrainUsage(brain)),
        toolNotes: () => toolNotesOf(loop, state.documents),
        proposals: () => {
          const items = proposalItemsOf(loop.proposals);
          return items.length > 0 ? items : null;
        },
        // Only links that exist: the platform's sections, what was found for this message, what the
        // tools returned, and what was already linked earlier — as in the discovery chat.
        finalize: (text) => {
          const scrubbed = scrubUnmintedCardClaims(
            scrubFakeToolProse(ensureUsefulCvAnswer(stripCvLoadingNarration(text), message, input.language)),
            loop.proposals.length > 0,
          );
          const items = [...platform.items, ...loop.items];
          const kept = keepKnownPlatformLinks(scrubbed, allowedPlatformLinks(items, earlier), knownItemTitles(items, earlier));
          if (kept !== scrubbed) {
            console.warn(JSON.stringify({ event: "ai_turn_unknown_link_removed", linesDropped: scrubbed.split("\n").length - kept.split("\n").length }));
          }
          // A group, specialist or job that exists and that the model only wrote as words is clickable too.
          const linked = linkNamedItems(kept, items, earlier);
          // A specialist's words never reach the model (forModel drops them; a name or a title comes cleared of
          // markers, numbers and links); should one slip through anyway, after any of the mode's tools — read or
          // proposed — the page markers and the links off the platform it could carry never reach the member.
          const safe = [...loop.toolResults, ...loop.proposals].some((entry) => PANFILO_TOOL_NAMES.has(entry.tool)) ? stripNegotiationArtifacts(linked) : linked;
          // A booking is waiting for the member's confirmation (a service, or a specialist's quote): they are always
          // told where they will see it, with the link, whether or not the model remembered to say so.
          return loop.proposals.some((proposal) => proposal.tool === "book_service" || proposal.tool === "accept_specialist_quote") && !linksReservations(safe)
            ? `${safe.trimEnd()}\n\n${reservationsNote(input.language)}`
            : safe;
        },
        call: async (signal): Promise<TurnModelCall> => {
          const answerCall = (after: ModelMessage[]) => d.callModel({ conversation: [...turnConversation(false), ...after], maxTokens: TURN_MAX_OUTPUT_TOKENS, signal });
          // allowDirect false: a plain tool-round's short text is not the member's answer (finalCall
          // writes in full). finalAnswer keeps streamed answers + text-then-tools (continueAfter).
          // Fake "[tool → card]" prose is scrubbed and reminted below. Business omits streamRound.
          const rounds = await runToolRounds({ conversation: () => turnConversation(), tools, maxRounds, deps: d, state: loop, allowDirect: false, signal, finalAnswer: answerCall });
          toolsUnavailable = rounds.toolsUnavailable;
          if (!signal?.aborted) {
            await remintProposalIfNeeded({
              message,
              history,
              earlierToolNotes: proposalNotes,
              state: loop,
              runTool: d.runTool,
            });
          }
          // Force mint on every real write ask. Bare CV «criar» is carved out inside
          // asksForConfirmationCard so gap questions are not wiped by card_missing.
          const mustMintCard = expectsMintedConfirmationCard({
            message,
            history,
            earlierToolNotes: proposalNotes,
            toollessProse: loop.toollessProse,
          });
          if (!signal?.aborted && loop.proposals.length === 0 && mustMintCard) {
            const fake = latestFakeToolClaimFromText(loop.toollessProse) ?? latestFakeToolClaimFromHistory(history);
            const hint = fake
              ? ` The model invented this without minting a card: ${fake.claim}. Call tool "${fake.tool}" now with full schema arguments derived from that claim and the conversation.`
              : " Call the matching write tool now with the full arguments already agreed.";
            const forced = await runToolRounds({
              conversation: () => [
                ...turnConversation(),
                {
                  role: "user",
                  content: `SYSTEM: No confirmation card was minted.${hint} Do not answer in prose; use the function-calling API only.`,
                },
              ],
              tools,
              maxRounds: 1,
              deps: { ...d, streamRound: undefined },
              state: loop,
              allowDirect: false,
              signal,
            });
            toolsUnavailable = toolsUnavailable || forced.toolsUnavailable;
          }
          if (loop.proposals.length === 0 && mustMintCard) {
            console.warn(JSON.stringify({ event: "panel_panfilo_card_missing" }));
            // Official sorry for real writes only (CV asks never reach here). Keep locale-specific so a
            // French journey chat never shows Portuguese — and so stripInventedCardApology on CV turns
            // does not collide with this path.
            const sorry = input.language === "en"
              ? "I could not mint the confirmation card in this answer. Ask again with the details to save — the card must appear here before anything changes."
              : input.language === "fr"
                ? "Je n'ai pas pu générer la carte de confirmation dans cette réponse. Redemandez avec les données à enregistrer — la carte doit s'afficher ici avant toute modification."
                : input.language === "es"
                  ? "No pude generar la tarjeta de confirmación en esta respuesta. Pídemelo otra vez con los datos a guardar — la tarjeta debe aparecer aquí antes de cualquier cambio."
                  : "Não consegui gerar o cartão de confirmação nesta resposta. Pede outra vez com os dados a guardar — o cartão tem de aparecer aqui antes de qualquer alteração.";
            return {
              upstream: syntheticUpstream(sorry, null),
              stage: "tools:card_missing",
              modelId: d.modelId,
              events: [],
              extraUsage: rounds.extra,
            };
          }
          return completeToolTurn({ loop: rounds, state: loop, modelId: d.modelId, finalCall: () => answerCall([]) });
        },
      } satisfies PreparedTurn;
    },
  };
}
