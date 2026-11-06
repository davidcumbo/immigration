import { isConfirmationShape, mintConfirmation, verifyConfirmation } from "./confirm";
import { findTool, ToolError, type ToolConfirmation, type ToolDefinition, type ToolDeps, type ToolKind, type ToolPreview } from "./registry";
import { toJsonSchema, validateInput } from "./schema";

/**
 * Runs one tool call the way every caller must: the tool is looked up by name (unknown → refused),
 * its arguments are validated and cleaned against its schema, the member's entitlement for it is
 * checked on the server, the per-kind rate limit is spent, and a consequential tool runs only
 * with a confirmation token minted for these exact arguments. Whatever the tool throws is turned
 * into a short, safe message — never a stack, never a provider body.
 *
 * The same function serves the model (worker/ai/toolTurn.ts) and the dashboard's own buttons
 * (POST /api/ai/tools/run), so there is one authorization path and one audit path.
 */

export type ToolRunOutcome =
  | { status: "ok"; name: string; kind: ToolKind; result: unknown }
  | { status: "confirmation_required"; name: string; args: Record<string, unknown>; token: string; expiresAt: number; summary: string; preview?: ToolPreview; target?: string }
  | { status: "refused"; name: string | null; code: "unknown_tool" | "invalid_args" | "entitlement" | "rate_limited" | "confirmation_invalid"; message: string }
  | { status: "error"; name: string; code: "unavailable" | "not_found" | "invalid"; message: string };

export interface ToolEntitlements {
  features?: Record<string, unknown>;
}

export interface ExecutorDeps {
  tools: ToolDeps;
  /** Signs confirmation tokens; a Worker secret, never the Supabase key. */
  secret: string;
  now(): number;
  allowRate(kind: ToolKind): Promise<boolean>;
  /** immitrip_entitlements() as the member; null when it could not be read (then gated tools are refused). */
  entitlements(): Promise<ToolEntitlements | null>;
}

export interface ToolCallRequest {
  name: unknown;
  args: unknown;
  confirmToken?: unknown;
  /** The card the member confirmed, as the page received it: signed with the token, so it is checked, never trusted. */
  preview?: unknown;
}

function featureOn(entitlements: ToolEntitlements | null, feature: ToolDefinition["feature"]): boolean {
  if (!feature) return true;
  if (!entitlements) return false;
  return entitlements.features?.[feature] === true;
}

export async function runTool(call: ToolCallRequest, deps: ExecutorDeps): Promise<ToolRunOutcome> {
  const tool = findTool(call.name);
  if (!tool) return { status: "refused", name: null, code: "unknown_tool", message: "Unknown tool." };

  const validated = validateInput(tool.input, call.args ?? {});
  if (!validated.ok) return { status: "refused", name: tool.name, code: "invalid_args", message: validated.error };
  const args = validated.value as Record<string, unknown>;

  if (tool.feature && !featureOn(await deps.entitlements(), tool.feature)) {
    return { status: "refused", name: tool.name, code: "entitlement", message: "This feature is not included in the member's plan." };
  }
  if (!(await deps.allowRate(tool.kind))) {
    return { status: "refused", name: tool.name, code: "rate_limited", message: "Too many tool calls. Try again in a moment." };
  }

  if (tool.consequential) {
    const offered = call.confirmToken !== undefined && call.confirmToken !== null;
    // A confirm already carried out — its answer lost, the button tapped twice — gets what it made, read back
    // for the signed arguments: never made twice, and never refused by a prepare that no longer finds
    // possible what the first confirm made. Only for a token minted here for these arguments and this card.
    if (offered && tool.replayed && (await verifyConfirmation(deps.secret, call.confirmToken, deps.tools.userId, tool.name, args, deps.now(), call.preview))) {
      // A read that fails finds nothing: the confirm runs as any other.
      const replay = await tool.replayed(args, deps.tools).catch(() => null);
      if (replay !== null) {
        console.log(JSON.stringify({ event: "ai_tool_replayed", tool: tool.name }));
        return { status: "ok", name: tool.name, kind: tool.kind, result: replay };
      }
    }
    // A tool that reads what its arguments would really do (a booking: the service, the price, whether the
    // time is still free) shows it on the card, and signs it with the token. It reads again when the member
    // confirms, so what they agreed to is what happens — and a token that is only junk costs no read.
    let prepared: ToolConfirmation | null = null;
    if (tool.prepare && (!offered || isConfirmationShape(call.confirmToken, deps.now()))) {
      try {
        prepared = await tool.prepare(args, deps.tools);
      } catch (error) {
        return failure(tool, error);
      }
    }
    const confirmed = await verifyConfirmation(deps.secret, call.confirmToken, deps.tools.userId, tool.name, args, deps.now(), prepared?.preview);
    if (!confirmed) {
      if (offered) {
        return { status: "refused", name: tool.name, code: "confirmation_invalid", message: "The confirmation expired or does not match. Ask again." };
      }
      const proposed = prepared?.args ?? args;
      const confirmation = await mintConfirmation(deps.secret, deps.tools.userId, tool.name, proposed, deps.now(), prepared?.preview);
      return {
        status: "confirmation_required",
        name: tool.name,
        args: proposed,
        token: confirmation.token,
        expiresAt: confirmation.expiresAt,
        summary: prepared?.summary ?? tool.name,
        ...(prepared?.preview ? { preview: prepared.preview } : {}),
        // What the change acts on, so the page keeps one card per target across answers too (worker/ai/toolTurn.ts computes the same for the model's proposals).
        ...(tool.target ? { target: tool.target(proposed) } : {}),
      };
    }
  }

  try {
    const result = await tool.run(args, deps.tools);
    return { status: "ok", name: tool.name, kind: tool.kind, result };
  } catch (error) {
    return failure(tool, error);
  }
}

/** Whatever a tool throws, as a short, safe outcome: a ToolError says what it means to; anything else is "unavailable". */
function failure(tool: ToolDefinition, error: unknown): ToolRunOutcome {
  if (error instanceof ToolError) return { status: "error", name: tool.name, code: error.code, message: error.message };
  console.error(JSON.stringify({ event: "ai_tool_failed", tool: tool.name }));
  return { status: "error", name: tool.name, code: "unavailable", message: "The tool is unavailable right now." };
}

/** The tools as the model receives them (OpenAI-compatible `tools`). */
export function toolsForModel(definitions: readonly ToolDefinition[]): Array<{ type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }> {
  return definitions.map((tool) => ({
    type: "function",
    function: { name: tool.name, description: tool.description, parameters: toJsonSchema(tool.input) },
  }));
}

/** What the dashboard lists: name, kind, whether it needs confirmation, and the schema it accepts. */
export function describeTools(definitions: readonly ToolDefinition[]): Array<{ name: string; description: string; kind: ToolKind; consequential: boolean; feature: string | null; input: Record<string, unknown> }> {
  return definitions.map((tool) => ({
    name: tool.name,
    description: tool.description,
    kind: tool.kind,
    consequential: tool.consequential,
    feature: tool.feature ?? null,
    input: toJsonSchema(tool.input),
  }));
}
