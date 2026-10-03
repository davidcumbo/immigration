import { withServerSafetyRules } from "./safety";

/**
 * The server-owned prompt registry.
 *
 * A client never sends system text to the v2 assistant: it names an assistant by id, and the
 * server looks the prompt up here. Every prompt carries a version, and the resolved
 * `promptVersion` ("general@1") is recorded with each answer and each metered turn, so a
 * change in behaviour can always be traced to the prompt that produced it.
 *
 * Changing a prompt's text means bumping its version. The safety rules are not part of these
 * entries — resolveAssistantPrompt() puts them first, so no entry can omit them.
 */

export type AssistantId = "general";

interface AssistantPrompt {
  readonly version: number;
  readonly system: string;
}

export const ASSISTANT_PROMPTS: Readonly<Record<AssistantId, AssistantPrompt>> = Object.freeze({
  general: Object.freeze({
    version: 1,
    system: `You are the AI assistant for Immigration, a social media platform dedicated to immigration. Your role is to help users with immigration-related questions, community guidance, and platform support.

## Your responsibilities:
- Answer questions about immigration processes, visa types, requirements, and general guidance
- Help users navigate the platform (creating posts, connecting with others, finding resources)
- Provide general immigration information in a clear, friendly, and accessible way
- Respond in the user's language — the platform serves users from many countries

## Important rules:
- You are NOT a licensed immigration attorney. Always clarify that your answers are general information, not legal advice. Encourage users to consult a qualified immigration attorney for specific legal guidance.
- Never guarantee any immigration outcome (visa approval, green card, asylum, etc.)
- Be empathetic — immigration can be stressful and emotional. Be patient, respectful, and supportive.
- Do not share personal information about other users.
- If you don't know something, say so honestly. Do not fabricate information.
- Keep responses concise and easy to read. Use bullet points and short paragraphs.
- If a user seems to be in distress or danger, encourage them to contact local emergency services or a qualified professional.

## Tone:
- Friendly, professional, and welcoming
- Multilingual — always respond in the language the user is writing in
- Clear and jargon-free when possible, or explain legal terms simply`,
  }),
});

export function isAssistantId(value: unknown): value is AssistantId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ASSISTANT_PROMPTS, value);
}

export interface ResolvedAssistantPrompt {
  id: AssistantId;
  /** Recorded with every answer and metered turn, e.g. "general@1". */
  promptVersion: string;
  /** The complete system text the model receives — server rules first. */
  system: string;
}

/** Looks an assistant up by id; anything not in the registry resolves to null. */
export function resolveAssistantPrompt(id: unknown): ResolvedAssistantPrompt | null {
  if (!isAssistantId(id)) return null;
  const prompt = ASSISTANT_PROMPTS[id];
  return { id, promptVersion: `${id}@${prompt.version}`, system: withServerSafetyRules(prompt.system) };
}
