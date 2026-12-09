import { useEffect, useState } from 'react';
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
import { clearPanfiloLaunchMessage, usePanfiloChatState } from '../../lib/activePanfiloChat';

/**
 * Holds the discovery turn while Panfilo.ai outlives /my-journey — the page reads the facade instead
 * of calling useAssistantTurn itself (one coordinator hook per conversation).
 *
 * Also the authoritative sender for queued launch messages (CV / Destinos / Home): those live on
 * activePanfiloChat.pendingLaunchMessage until THIS live `send` accepts them — never on an IDLE facade.
 */
export function PanfiloJourneyKeepAlive() {
  const { user } = useAuth();
  const { language } = useLanguage();
  const { chat } = usePanfiloChatState();
  const [discoveryMessages, setDiscoveryMessages] = useJourneyPanfiloMessages();
  const assistantProposals = useAssistantProposals({ userId: user?.id });
  const userId = chat?.userId;
  const launchText = chat?.pendingLaunchMessage?.trim() || '';
  const launchJobId = chat?.pendingLaunchJobId?.trim().toLowerCase() || '';
  const [turnReady, setTurnReady] = useState(false);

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

  // Publish over the previous facade — never null between updates (IDLE send → false).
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
    if (!userId) {
      setTurnReady(false);
      return;
    }
    let cancelled = false;
    setTurnReady(false);
    void load().finally(() => {
      if (!cancelled) setTurnReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, load]);

  // Drain the durable launch queue with the LIVE send only. Retries on every relevant change
  // until send accepts — then clear. Never clears on failure. Already-landed words only clear.
  useEffect(() => {
    if (!turnReady || !userId || !launchText || sending) return;
    if (discoveryMessages.length === 0) return;
    if (discoveryMessages.some((m) => m.role === 'user' && m.content === launchText)) {
      clearPanfiloLaunchMessage();
      return;
    }
    const question: ChatBubble = { id: crypto.randomUUID(), role: 'user', content: launchText };
    if (!send({
      question,
      conversation: [...discoveryMessages, question],
      ...(launchJobId ? { jobId: launchJobId } : {}),
    })) return;
    clearPanfiloLaunchMessage();
    void persistJourneyDiscoveryMessage(userId, 'user', launchText);
  }, [turnReady, userId, launchText, launchJobId, sending, discoveryMessages, send]);

  return null;
}
