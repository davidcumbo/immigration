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

  useEffect(() => {
    setJourneyPanfiloTurnFacade({
      sending: discoveryTurn.sending,
      awaitingFirstToken: discoveryTurn.awaitingFirstToken,
      loadFailed: discoveryTurn.loadFailed,
      pending: discoveryTurn.pending,
      failure: discoveryTurn.failure,
      limitError: discoveryTurn.limitError,
      engineRef: discoveryTurn.engineRef,
      send: discoveryTurn.send,
      retry: discoveryTurn.retry,
      resetConversation: discoveryTurn.resetConversation,
      keepPending: discoveryTurn.keepPending,
      load: discoveryTurn.load,
      dismissLimit: discoveryTurn.dismissLimit,
    });
    return () => setJourneyPanfiloTurnFacade(null);
  }, [discoveryTurn]);

  useEffect(() => {
    if (!userId) return;
    void discoveryTurn.load();
  }, [userId, discoveryTurn]);

  return null;
}
