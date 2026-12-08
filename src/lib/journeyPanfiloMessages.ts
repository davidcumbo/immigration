import { useCallback, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import type { ChatBubble } from '../hooks/useAssistantTurn';

/**
 * Discovery messages shared between MyJourneyPage and the keep-alive host — one list while a
 * Panfilo.ai turn outlives the route.
 */
let messages: ChatBubble[] = [];
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

export function getJourneyPanfiloMessages(): ChatBubble[] {
  return messages;
}

export function setJourneyPanfiloMessages(next: SetStateAction<ChatBubble[]>): void {
  messages = typeof next === 'function' ? next(messages) : next;
  notify();
}

export function resetJourneyPanfiloMessages(): void {
  messages = [];
  notify();
}

export function useJourneyPanfiloMessages(): [ChatBubble[], Dispatch<SetStateAction<ChatBubble[]>>] {
  const snapshot = useSyncExternalStore(
    useCallback((listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }, []),
    () => messages,
    () => messages,
  );
  const set = useCallback((next: SetStateAction<ChatBubble[]>) => {
    setJourneyPanfiloMessages(next);
  }, []);
  return [snapshot, set];
}