import type { ChatBubble } from '../hooks/useAssistantTurn';
import { supabase } from './supabase';

/**
 * Callbacks only MyJourneyPage can run while a turn may finish in the keep-alive host.
 */
export type JourneyPanfiloAfterAnswer = (answer: string) => Promise<void>;

let afterAnswer: JourneyPanfiloAfterAnswer | null = null;
let fastSystemPrompt: ((conversation: ChatBubble[]) => string) | null = null;

/** Legacy discovery transcript row — kept out of src/components/panfilo (security gate). */
export async function persistJourneyDiscoveryMessage(
  userId: string | null | undefined,
  role: 'user' | 'assistant',
  content: string,
): Promise<void> {
  if (!userId) return;
  const { error } = await supabase.from('journey_discovery_messages').insert({ user_id: userId, role, content });
  if (error) console.error('Error saving discovery message:', error);
}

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