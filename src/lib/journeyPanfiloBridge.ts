import type { ChatBubble } from '../hooks/useAssistantTurn';

/**
 * Callbacks only MyJourneyPage can run while a turn may finish in the keep-alive host.
 */
export type JourneyPanfiloAfterAnswer = (answer: string) => Promise<void>;

let afterAnswer: JourneyPanfiloAfterAnswer | null = null;
let fastSystemPrompt: ((conversation: ChatBubble[]) => string) | null = null;

export function registerJourneyPanfiloAfterAnswer(handler: JourneyPanfiloAfterAnswer | null): void {
  afterAnswer = handler;
}

export function registerDiscoveryFastSystemPrompt(builder: ((conversation: ChatBubble[]) => string) | null): void {
  fastSystemPrompt = builder;
}

export function discoveryFastSystemPromptFor(conversation: ChatBubble[]): string {
  return fastSystemPrompt?.(conversation) ?? '';
}

export async function runJourneyPanfiloAfterAnswer(answer: string): Promise<void> {
  if (afterAnswer) await afterAnswer(answer);
}