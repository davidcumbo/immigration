import { useSyncExternalStore } from 'react';
import type { PendingTurn } from '../hooks/useAssistantTurn';
import type { LoadedConversation } from '../hooks/useAssistantTurn';
import type { AssistantEngine } from '../hooks/useAssistantTurn';
import type { RefObject } from 'react';

export interface JourneyPanfiloTurnFacade {
  sending: boolean;
  awaitingFirstToken: boolean;
  loadFailed: boolean;
  engineRef: RefObject<AssistantEngine>;
  send: (pending: PendingTurn) => boolean;
  retry: () => void;
  resetConversation: () => Promise<void>;
  keepPending: (messages: import('../hooks/useAssistantTurn').ChatBubble[]) => import('../hooks/useAssistantTurn').ChatBubble[];
  load: () => Promise<LoadedConversation | null>;
  dismissLimit: () => void;
}

const IDLE: JourneyPanfiloTurnFacade = {
  sending: false,
  awaitingFirstToken: false,
  loadFailed: false,
  engineRef: { current: 'unknown' },
  send: () => false,
  retry: () => undefined,
  resetConversation: async () => undefined,
  keepPending: (messages) => messages,
  load: async () => null,
  dismissLimit: () => undefined,
};

let facade: JourneyPanfiloTurnFacade = IDLE;
const listeners = new Set<() => void>();

export function setJourneyPanfiloTurnFacade(next: JourneyPanfiloTurnFacade | null): void {
  facade = next ?? IDLE;
  listeners.forEach((listener) => listener());
}

export function useJourneyPanfiloTurn(): JourneyPanfiloTurnFacade {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => facade,
    () => facade,
  );
}