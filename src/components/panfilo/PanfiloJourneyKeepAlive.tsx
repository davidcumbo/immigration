import { useEffect } from 'react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { streamChat } from '../../lib/aiClient';
import { useAssistantTurn, type ChatBubble } from '../../hooks/useAssistantTurn';
import { useAssistantProposals } from '../ai/AssistantProposals';
import {
  discoveryFastSystemPromptFor,
  persistJourneyDiscoveryMessage,
  runJourneyPanfiloAfterAnswer,
} from '../../lib/journeyPanfiloBridge';
import { useJourneyPanfiloMessages } from '../../lib/journeyPanfiloMessages';
import { setJourneyPanfiloTurnFacade } from '../../lib/journeyPanfiloTurnFacade';
import { usePanfiloChatState } from '../../lib/activePanfiloChat';

/**
 * Holds the discovery turn while Panfilo.ai outlives /my-journey — the page reads the facade instead
 * of calling useAssistantTurn itself (one coordinator hook per conversation).
 */
export function PanfiloJourneyKeepAlive() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const { chat } = usePanfiloChatState();
  const [, setDiscoveryMessages] = useJourneyPanfiloMessages();
  const assistantProposals = useAssistantProposals({ userId: user?.id });
  const userId = chat?.userId;

  const discoveryTurn = useAssistantTurn({
    requestKey: 'journey-discovery:' + (userId ?? 'current-user'),
    kind: 'discovery',
    language,
    setMessages: setDiscoveryMessages,
    onUsage: () => undefined,
    proposals: assistantProposals,
    legacy: (pending, io) => streamChat(pending.conversation, io.onToken, {
      signal: io.signal,
      system: discoveryFastSystemPromptFor(pending.conversation),
      maxTokens: 1536,
      reasoningEffort: 'low',
    }),
    onLegacy: async (pending) => {
      await persistJourneyDiscoveryMessage(userId, 'user', pending.question.content);
    },
    afterAnswer: async (_messages: ChatBubble[], answer: string) => {
      await runJourneyPanfiloAfterAnswer(answer);
    },
  });

  // Depend on the stable callbacks / view fields — never the whole `discoveryTurn`
  // object. `useAssistantTurn` returns a fresh object every render; listing it here
  // re-ran load() + tore down the facade on every setView → Maximum update depth →
  // root ErrorBoundary ("Algo correu mal.") the moment the chat opened.
  const {
    sending,
    awaitingFirstToken,
    loadFailed,
    pending,
    failure,
    limitError,
    engineRef,
    send,
    retry,
    resetConversation,
    keepPending,
    load,
    dismissLimit,
  } = discoveryTurn;

  // Publish over the previous facade — never null it between updates. A cleanup that
  // called setJourneyPanfiloTurnFacade(null) swapped in IDLE (send → false) for one
  // paint; MyJourney's pending launch prompt then called send and dropped the CV
  // auto-send ("Criar com IA" / "Criar CV para esta vaga") silently.
  useEffect(() => {
    setJourneyPanfiloTurnFacade({
      sending,
      awaitingFirstToken,
      loadFailed,
      pending,
      failure,
      limitError,
      engineRef,
      send,
      retry,
      resetConversation,
      keepPending,
      load,
      dismissLimit,
    });
  }, [
    sending,
    awaitingFirstToken,
    loadFailed,
    pending,
    failure,
    limitError,
    engineRef,
    send,
    retry,
    resetConversation,
    keepPending,
    load,
    dismissLimit,
  ]);

  useEffect(() => {
    return () => setJourneyPanfiloTurnFacade(null);
  }, []);

  useEffect(() => {
    if (!userId) return;
    void load();
  }, [userId, load]);

  return null;
}
