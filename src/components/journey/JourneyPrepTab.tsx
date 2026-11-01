import React, { useState, useEffect, useRef } from 'react';
import { useScrollLock } from '../../lib/scrollLock';
import { motion, AnimatePresence } from 'motion/react';
import {
  Mic,
  RefreshCw,
  Sparkles,
  Copy,
  RotateCcw,
  MessageSquare,
  Shield,
  Building,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Paperclip,
  FileText,
  Star,
  X,
  LifeBuoy
} from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { streamChat, generateAI } from '../../lib/aiClient';
import { getMyUsageStatus, type AiUsageStatus } from '../../lib/aiUsageClient';
import { getSignedUrl } from '../../lib/storage';
import { buildInterviewDocumentPrompt, buildInterviewSystemPrompt, getInterviewOpening, interviewTranscript } from '../../lib/panfiloInterview';
import type { BrainFeature, BrainInstruction } from '../../lib/panfiloBrain';
import { INTERVIEW_BLOCK_MARKERS, displayAssistantText } from '../../lib/panfiloText';
import { EMPTY_PANFILO_CONVERSATION, isPanfiloClosedFor, readPanfiloConversation, usePanfiloAds } from '../../lib/panfiloAds';
import { usePanfiloRequests } from '../../lib/panfiloRequests';
import { CompactAdCard } from '../ads/CompactAdCard';
import { PanfiloLink } from './PanfiloLink';
import { ChatMarkdown } from './ChatMarkdown';
import { useChatFollow } from '../../hooks/useChatFollow';
import { AssistantError } from '../../lib/aiAssistantClient';
import { CONVERSATION_LOAD_FAILURE } from '../../lib/assistantTurnRetry';
import { useAssistantTurn, type ChatBubble, type LoadedConversation, type PendingTurn } from '../../hooks/useAssistantTurn';
import { AI_INLINE_FILE_ERROR_KEYS, prepareAiInlineFile } from '../../lib/aiInlineFile';
import { supabase } from '../../lib/supabase';
import type { Json } from '../../lib/database.types';
import { PanfiloAvatar } from '../PanfiloAvatar';
import { AiUsageBanner, AiLimitInlineNotice } from '../ai/AiUsageBanner';
import { PanfiloAnswerHeader, PanfiloChatHeader, PanfiloComposer, PanfiloMessageActions } from '../ai/PanfiloChat';
import { AssistantTurnNotice } from '../ai/AssistantTurnNotice';
import { ChoiceRow, TopicRow } from './JourneyRows';
import '../ui/listRows.css';
import './journey.css';

interface PickableDocument {
  id: string;
  title: string;
  image_url: string | null;
  storage_path?: string;
}

type ChatRole = 'emigration_agent' | 'embassy_agent' | 'asylum_agent';

// Messages loaded from localStorage or an older saved chat (from before
// starring existed) may not carry an id — backfills one so they're starrable
// too, without needing a DB migration to touch the JSONB blob itself.
function withMessageIds(arr: Array<Partial<ChatBubble> & { role: 'user' | 'assistant'; content: string }>): ChatBubble[] {
  return arr.map((m) => ({ ...m, id: m.id || crypto.randomUUID() }));
}

// Helper function to parse model response and extract correctness feedback if present
const parseMessageContent = (raw: string) => {
  // Internal context a model echoed, and a coaching block or tag still arriving in the
  // stream, are never painted (src/lib/panfiloText.ts).
  const content = displayAssistantText(raw, INTERVIEW_BLOCK_MARKERS);
  const correctRegex = /\[CORRECT_ANSWER\]([\s\S]*?)\[\/CORRECT_ANSWER\]/i;
  const match = content.match(correctRegex);
  let cleanContent = content;
  let correctAnswer: string | null = null;

  if (match) {
    correctAnswer = match[1].trim();
    // Ensure Explicação Estratégica / Strategic Explanation / Explication stratégique starts in a new paragraph
    correctAnswer = correctAnswer.replace(
      /(?:\r?\n|\s)*(?:\*\*|)(Explicação Estratégica|Strategic Explanation|Explication stratégique)(?:\*\*|):?/gi,
      (match, p1) => `\n\n**${p1}:**`
    ).trim();
    cleanContent = content.replace(correctRegex, '').trim();
  }

  // The officer's persona is instructed to append this tag whenever it asks
  // the candidate to present/show a document — it's a signal for the UI, not
  // something the candidate should ever see.
  const requestsDocument = /\[REQUEST_DOCUMENT\]/i.test(cleanContent);
  if (requestsDocument) {
    cleanContent = cleanContent.replace(/\[REQUEST_DOCUMENT\]/gi, '').trim();
  }

  return { cleanContent, correctAnswer, requestsDocument };
};

const markdownComponents = {
  strong: ({ node, ...props }: any) => <strong className="font-extrabold text-foreground" {...props} />,
  p: ({ node, ...props }: any) => <p className="mb-2 last:mb-0" {...props} />,
  ul: ({ node, ...props }: any) => <ul className="list-disc pl-4 mb-2" {...props} />,
  ol: ({ node, ...props }: any) => <ol className="list-decimal pl-4 mb-2" {...props} />,
  li: ({ node, ...props }: any) => <li className="mb-1" {...props} />,
  // Platform pages open in the app; anything else in a new tab (the same links as the discovery chat).
  a: PanfiloLink,
};

// Compact, expandable coaching note shown below an interviewer response.
const FeedbackBar: React.FC<{ correctAnswer: string }> = ({ correctAnswer }) => {
  const [isOpen, setIsOpen] = useState(false);
  const { language } = useLanguage();

  const label = language === 'en'
    ? `Suggested Correct Answer (Click to ${isOpen ? 'collapse' : 'expand'})`
    : language === 'fr'
    ? `Réponse correcte suggérée (Cliquez pour ${isOpen ? 'réduire' : 'développer'})`
    : `Resposta Correta Sugerida (Clique para ${isOpen ? 'recolher' : 'expandir'})`;

  return (
    <div className="mt-4 border-l-2 border-accent pl-3 transition-all duration-300">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full cursor-pointer select-none items-center justify-between border-none py-1 text-left text-xs font-semibold text-accent transition-colors hover:text-[#1a8cd8]"
      >
        <span className="flex items-center gap-1.5">
          <span className="w-1 h-1 rounded-full bg-accent animate-pulse" />
          {label}
        </span>
        {isOpen ? <ChevronUp size={10} className="text-accent" /> : <ChevronDown size={10} className="text-accent" />}
      </button>
      
      {isOpen && (
        <div className="pt-3 text-sm text-muted-foreground">
          <div className="prose dark:prose-invert max-w-none text-sm leading-relaxed prose-p:text-foreground prose-li:text-foreground">
            <ChatMarkdown components={markdownComponents}>{correctAnswer}</ChatMarkdown>
          </div>
        </div>
      )}
    </div>
  );
};

interface JourneyPrepTabProps {
  profile: any;
  user: any;
  isPreparingInterview: boolean;
  prepareInterview: () => Promise<void>;
  interviewContent: string;
  setInterviewContent?: (content: string | null) => void;
  addToast: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void;
  t: (key: string) => string;
  /** Journey documents (passport, proof of funds, etc.) the candidate can hand
   *  the simulated officer when it asks to see one. Only entries with an
   *  uploaded image are pickable. */
  documents?: PickableDocument[];
  /** The admin brain a prompt carries (and records for the usage charts) — the
   *  journey page's selection, so the fallback path matches the server's. */
  brainFor?: (feature: BrainFeature) => BrainInstruction[];
  /** The open screen (`?screen=`): null is the tool's list; 'chat' and 'guide' are its two screens. */
  screen: string | null;
  onOpenScreen: (screen: string | null) => void;
}

export const JourneyPrepTab: React.FC<JourneyPrepTabProps> = ({
  profile,
  user,
  isPreparingInterview,
  prepareInterview,
  interviewContent,
  setInterviewContent,
  addToast,
  t,
  documents = [],
  brainFor,
  screen,
  onOpenScreen
}) => {
  const { language } = useLanguage();

  // New States for Live Interview Simulation with localStorage Persistence
  const [chatRole, setChatRole] = useState<ChatRole>(() => {
    try {
      return (localStorage.getItem('panfilo_chat_role') as ChatRole) || 'emigration_agent';
    } catch {
      return 'emigration_agent';
    }
  });

  const [chatMode, setChatMode] = useState<'interview' | 'doubts'>(() => {
    try {
      return (localStorage.getItem('panfilo_chat_mode') as 'interview' | 'doubts') || 'interview';
    } catch {
      return 'interview';
    }
  });

  // Conversation content is private and comes only from the RLS-protected database.
  // It is deliberately never copied into localStorage.
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  // Starred-message ids for the signed-in user, and whether the list below is
  // currently filtered down to just those. Real DB rows (journey_chat_starred_
  // messages), not local-only state — see handleToggleStar/clearStarredMessages.
  const [starredIds, setStarredIds] = useState<Set<string>>(new Set());
  const [showStarredOnly, setShowStarredOnly] = useState(false);

  const [inputMessage, setInputMessage] = useState('');
  // Index of the assistant message whose "select a document" picker is open.
  const [docPickerOpenFor, setDocPickerOpenFor] = useState<number | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  // Conversation Mode + Interlocutor toggles used to sit inline in the header
  // at all times, adding real height to it — now tucked behind a single
  // button that opens them in a modal instead.
  const [showConversationSettings, setShowConversationSettings] = useState(false);
  // Claude-Code-style usage banner: the latest session/week/advanced/credit snapshot (refreshed
  // after every AI call).
  const [aiUsage, setAiUsage] = useState<AiUsageStatus | null>(null);

  // The simulation's turns — a typed answer or a document handed to the officer, one at a time:
  // the question on screen at once, the automatic retries, and the red row with what stopped it
  // (src/hooks/useAssistantTurn.ts, the same as the Painel de Viagem's Panfilo.ai).
  const prepTurn = useAssistantTurn({
    requestKey: 'journey-prep:' + (user?.id ?? 'current-user'),
    kind: 'interview',
    language,
    interview: { role: chatRole, mode: chatMode },
    setMessages,
    onUsage: setAiUsage,
    legacy: (pending, io) => (pending.documentId
      ? legacyDocumentReaction(pending)
      : streamChat(pending.conversation, io.onToken, {
          system: getSystemInstruction(chatMode, chatRole),
          temperature: 0.5,
          maxTokens: 2048,
          signal: io.signal,
          onUsage: setAiUsage,
        })),
    // Only the legacy path keeps the transcript in Postgres; under v2 the server stores the exchange.
    afterAnswer: (final): Promise<void> => (prepTurn.engineRef.current === 'legacy' ? persistInterviewChat(final) : Promise.resolve()),
  });
  const isSendingMessage = prepTurn.sending;
  const awaitingFirstToken = prepTurn.awaitingFirstToken;
  const isSendingDocument = prepTurn.sending && !!prepTurn.pending?.documentId;

  // Sponsored partner (HIMMIH Ads, PANFILO_SPONSORED — lib/ads/panfiloPlan.ts): only in the
  // questions mode, never during an interview simulation nor with the asylum interlocutor; only
  // after an answer that is a moment for it (a question about something a partner does, the
  // routes), never one asking for a document or grading an answer, never while Panfilo is
  // writing. Read from what is on screen; nothing reaches the AI's prompt or context.
  const prepAdConversation = React.useMemo(
    () => (chatMode === 'interview' || isSendingMessage ? EMPTY_PANFILO_CONVERSATION : readPanfiloConversation(messages, {
      chat: 'prep',
      shown: (content) => parseMessageContent(content).cleanContent,
    })),
    [chatMode, isSendingMessage, messages],
  );
  // Modo PANFILO.ai: no sponsored card on either Panfilo surface while a request for quotes is open
  // (the same read the Painel's chat makes: one query, shared through its key).
  const panfiloRequests = usePanfiloRequests();
  const prepAds = usePanfiloAds({
    enabled: chatMode !== 'interview' && !showStarredOnly,
    surfaceKey: 'PANFILO:prep',
    conversation: prepAdConversation,
    closed: chatRole === 'asylum_agent' || isPanfiloClosedFor(profile) || panfiloRequests.hasOpen,
  });
  const prepAd = chatMode !== 'interview' && !isSendingMessage && !awaitingFirstToken && !isSendingDocument
    ? prepAds.card
    : undefined;

  useEffect(() => {
    let cancelled = false;
    getMyUsageStatus()
      .then((status) => { if (!cancelled) setAiUsage(status); })
      .catch(() => {
        // Silent — the banner just stays hidden until the first successful AI call reports it.
      });
    return () => { cancelled = true; };
  }, []);

  // The transcript stored before v2 (journey_ai_outputs): on screen only where the server keeps
  // this account off v2. Under v2 the server's own conversation is the one shown.
  const storedTranscriptRef = useRef<ChatBubble[]>([]);
  // A conversation that could not be read shows nothing in its place: the chat says so, with a
  // button to read it again, and sends nothing meanwhile.
  const showConversation = (loaded: LoadedConversation | null) => {
    if (!loaded) return;
    if ('messages' in loaded) {
      if (loaded.messages.length > 0) setMessages(loaded.messages);
    } else if (storedTranscriptRef.current.length > 0) {
      setMessages(prepTurn.keepPending(storedTranscriptRef.current));
    }
  };

  // Hydrate the live chat (role/mode/messages) from the DB — it's the durable source of
  // truth across devices/browsers; localStorage above only avoids a blank flash on mount.
  // Role and mode always come from journey_ai_outputs; the messages come from the server
  // conversation when v2 is on (its first read imports the Postgres copy).
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const stored = supabase
      .from('journey_ai_outputs')
      .select('interview_chat_role, interview_chat_mode, interview_chat_messages')
      .eq('user_id', user.id)
      .maybeSingle();
    Promise.all([stored, prepTurn.load()]).then(([{ data, error }, loaded]) => {
      if (cancelled) return;
      if (error) console.error('Error loading chat state:', error);
      if (data) {
        if (data.interview_chat_role === 'emigration_agent' || data.interview_chat_role === 'embassy_agent' || data.interview_chat_role === 'asylum_agent') {
          setChatRole(data.interview_chat_role);
        }
        if (data.interview_chat_mode === 'interview' || data.interview_chat_mode === 'doubts') {
          setChatMode(data.interview_chat_mode);
        }
        if (Array.isArray(data.interview_chat_messages)) {
          storedTranscriptRef.current = withMessageIds(data.interview_chat_messages as unknown as Array<Partial<ChatBubble> & { role: 'user' | 'assistant'; content: string }>);
        }
      }
      showConversation(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Which of this user's messages are starred — real DB rows, loaded once per
  // signed-in user (not per-chat: see the migration's comment on why starring
  // and the chat's own JSONB blob aren't FK-linked).
  useEffect(() => {
    if (!user?.id) {
      setStarredIds(new Set());
      return;
    }
    let cancelled = false;
    supabase
      .from('journey_chat_starred_messages')
      .select('message_id')
      .eq('user_id', user.id)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) { console.error('Error loading starred messages:', error); return; }
        setStarredIds(new Set((data || []).map((r: any) => r.message_id)));
      });
    return () => { cancelled = true; };
  }, [user?.id]);

  const handleToggleStar = async (messageId: string) => {
    if (!user?.id) return;
    const wasStarred = starredIds.has(messageId);
    setStarredIds((prev) => {
      const next = new Set(prev);
      if (wasStarred) next.delete(messageId); else next.add(messageId);
      return next;
    });
    try {
      if (wasStarred) {
        const { error } = await supabase
          .from('journey_chat_starred_messages')
          .delete()
          .eq('user_id', user.id)
          .eq('message_id', messageId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('journey_chat_starred_messages')
          .insert({ user_id: user.id, message_id: messageId });
        if (error) {
          if (error.code === '23505') return; // already starred — optimistic state already correct
          throw error;
        }
      }
    } catch (err) {
      console.error('Error toggling starred message:', err);
      setStarredIds((prev) => {
        const next = new Set(prev);
        if (wasStarred) next.add(messageId); else next.delete(messageId);
        return next;
      });
    }
  };

  // Fired alongside every "restart simulation" action — the chat itself
  // (interview_chat_messages) is about to be wiped, so any stars pointing at
  // its messages would otherwise dangle forever with nothing to reference.
  // Scoped to THIS chat's own message ids (the current `messages`, read
  // before it's cleared): journey_chat_starred_messages is shared with the
  // Discovery chat on MyJourneyPage's Home tab, so a blanket
  // delete-all-for-user here would wipe that chat's stars too.
  const clearStarredMessages = () => {
    if (!user?.id) return;
    const clearedMessageIds = messages.map((m) => m.id).filter(Boolean);
    if (clearedMessageIds.length === 0) { setShowStarredOnly(false); return; }
    setStarredIds((prev) => {
      const next = new Set(prev);
      clearedMessageIds.forEach((id) => next.delete(id));
      return next;
    });
    setShowStarredOnly(false);
    supabase
      .from('journey_chat_starred_messages')
      .delete()
      .eq('user_id', user.id)
      .in('message_id', clearedMessageIds)
      .then(({ error }) => {
        if (error) console.error('Error clearing starred messages:', error);
      });
  };

  // The expanded chat holds the platform's counted scroll lock (lib/scrollLock.ts).
  useScrollLock(isExpanded, 'JourneyPrepExpanded');

  // The openings and prompts live in src/lib/panfiloInterview.ts, shared with the Worker's v2 path.
  const getInitialMessage = (role: ChatRole, mode: 'interview' | 'doubts') => getInterviewOpening(role, mode, language);

  // Shared by the text chat (streamChat) and the document-analysis call
  // (generateAI) below, so both talk to the candidate as the exact same
  // officer persona instead of the vision call improvising a fresh one.
  const getSystemInstruction = (mode: 'interview' | 'doubts', role: ChatRole): string =>
    buildInterviewSystemPrompt(mode, role, language, profile, brainFor?.('interview_chat') ?? []);

  // Written when the member changes the persona or the mode, and — on the legacy path only —
  // after every answer. Under v2 the server stores the exchange: no write per message.
  const persistInterviewChat = async (
    nextMessages: ChatBubble[],
    nextRole: ChatRole = chatRole,
    nextMode: 'interview' | 'doubts' = chatMode,
  ): Promise<void> => {
    if (!user?.id) return;

    // The persona and mode are preferences, kept here on every path. The messages only on the
    // legacy path: under v2 the server stores them, and while the path is undecided nothing
    // is written (the legacy fallback writes the whole list once it knows).
    if (prepTurn.engineRef.current !== 'legacy') {
      const { error } = await supabase
        .from('journey_ai_outputs')
        .upsert({
          user_id: user.id,
          interview_chat_role: nextRole,
          interview_chat_mode: nextMode,
          updated_at: new Date().toISOString(),
        });
      if (error) throw error;
      return;
    }

    // Bound the durable transcript well below the database JSON safety limit.
    const durableMessages = nextMessages.slice(-80).map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content.slice(0, 4000),
    }));

    const { error } = await supabase
      .from('journey_ai_outputs')
      .upsert({
        user_id: user.id,
        interview_chat_role: nextRole,
        interview_chat_mode: nextMode,
        interview_chat_messages: durableMessages as unknown as Json,
        updated_at: new Date().toISOString(),
      });
    if (error) throw error;
  };

  // Only non-sensitive display preferences are cached in localStorage.
  useEffect(() => {
    try {
      localStorage.setItem('panfilo_chat_role', chatRole);
    } catch (e) {
      console.error(e);
    }
  }, [chatRole]);

  useEffect(() => {
    try {
      localStorage.setItem('panfilo_chat_mode', chatMode);
    } catch (e) {
      console.error(e);
    }
  }, [chatMode]);

  // Initial message when guide is active and messages is empty
  useEffect(() => {
    if (interviewContent && messages.length === 0) {
      setMessages([
        {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: getInitialMessage(chatRole, chatMode)
        }
      ]);
    }
  }, [interviewContent]);

  const handleRoleChange = (role: ChatRole) => {
    // A new simulation: the answer on its way is cancelled and the server's copy deleted first.
    void prepTurn.resetConversation();
    setChatRole(role);
    const initialMessages: ChatBubble[] = [{
      id: crypto.randomUUID(),
      role: 'assistant',
      content: getInitialMessage(role, chatMode),
    }];
    setMessages(initialMessages);
    void persistInterviewChat(initialMessages, role, chatMode).catch((error) => {
      console.error('Error saving interview role change:', error);
    });
    clearStarredMessages();
  };

  const handleModeChange = (mode: 'interview' | 'doubts') => {
    void prepTurn.resetConversation();
    setChatMode(mode);
    const initialMessages: ChatBubble[] = [{
      id: crypto.randomUUID(),
      role: 'assistant',
      content: getInitialMessage(chatRole, mode),
    }];
    setMessages(initialMessages);
    void persistInterviewChat(initialMessages, chatRole, mode).catch((error) => {
      console.error('Error saving interview mode change:', error);
    });
    clearStarredMessages();
  };
  // The message list follows the newest line (src/hooks/useChatFollow.ts) and starts at its end when
  // it mounts — the chat panel only mounts once interviewContent is there. A smooth scrollIntoView on
  // every streamed frame restarted its animation each time and moved the whole page with the list.
  const chatFollow = useChatFollow([messages, awaitingFirstToken, isExpanded]);

  const handleSendMessage = () => {
    const userText = inputMessage.trim();
    if (!userText) return;
    const question: ChatBubble = { id: crypto.randomUUID(), role: 'user', content: userText };
    // Refused while an answer is on its way or the conversation is not read: the text stays typed.
    if (prepTurn.send({ question, conversation: [...messages, question] })) {
      chatFollow.follow();
      setInputMessage('');
    }
  };
  // Hands a document the candidate already has in the Documentos tab to the officer, instead of
  // asking them to describe it in words — a turn like any other, with the document's id: under
  // v2 the server reads the file from private storage itself, shows it to the officer and stores
  // the exchange.
  const handleDocumentSelected = (doc: PickableDocument) => {
    const question: ChatBubble = { id: crypto.randomUUID(), role: 'user', content: `${t('documentSent') || 'Documento enviado'}: ${doc.title}` };
    if (prepTurn.send({ question, conversation: [...messages, question], documentId: doc.id })) {
      chatFollow.follow();
      setDocPickerOpenFor(null);
    }
  };

  // The officer's reaction where the server keeps this account off v2: the browser reads the
  // file and asks the vision-capable generateAI() proxy, since the officer must actually see it.
  const legacyDocumentReaction = async (pending: PendingTurn): Promise<string> => {
    const doc = documents.find((candidate) => candidate.id === pending.documentId);
    let fetchUrl = doc?.image_url || '';
    if (doc?.storage_path && !doc.storage_path.startsWith('http')) {
      fetchUrl = await getSignedUrl(doc.storage_path);
    }
    if (!doc || !fetchUrl) throw new AssistantError('invalid', { detail: t('aiDocFetchFailed') });

    const response = await fetch(fetchUrl);
    if (!response.ok) throw new Error(`HTTP error ${response.status}`);
    const blob = await response.blob();

    // Shrinks images until they fit what the server accepts, and refuses what the model
    // cannot read — the officer must never "react" to a document it did not receive.
    const inlineFile = await prepareAiInlineFile(blob);
    if ('reason' in inlineFile) throw new AssistantError('invalid', { detail: t(AI_INLINE_FILE_ERROR_KEYS[inlineFile.reason]) });
    const { mimeType, data: base64Data } = inlineFile;

    // Last 10 turns is enough context for the officer to react coherently
    // without ballooning the prompt on a long simulation.
    const transcript = interviewTranscript(pending.conversation);

    const result = await generateAI({
      model: 'gemini-3.5-flash',
      contents: [{
        parts: [
          {
            text: buildInterviewDocumentPrompt({ system: getSystemInstruction(chatMode, chatRole), transcript, documentTitle: doc.title })
          },
          { inlineData: { mimeType, data: base64Data } }
        ]
      }]
    });
    if (result.usage) setAiUsage(result.usage);
    return result.text || '';
  };

  // A link to the chat or the guide before a simulation exists lands on the start screen.
  const view = interviewContent ? screen : null;
  const roleLabel = chatRole === 'emigration_agent' ? t('immigration') : chatRole === 'embassy_agent' ? t('embassy') : t('asylum');

  return (
    <motion.div
      key="prep"
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
    >
      {!interviewContent && (
        <div className="ui-list-page">
          <section>
            <h2 className="ui-list-heading">{t('journeyPrepPractice')}</h2>
            <div className="ui-card">
              <div className="ui-row">
                <p className="ui-row-desc">{t('consularInterviewPrepDesc')}</p>
              </div>
              <div className="ui-row ui-row--actions">
                <button
                  type="button"
                  onClick={prepareInterview}
                  disabled={isPreparingInterview}
                  className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-35"
                >
                  {isPreparingInterview ? (
                    <>
                      <RefreshCw size={14} className="animate-spin" />
                      {t('analysingProfileCaps')}
                    </>
                  ) : (
                    <>
                      <Sparkles size={14} />
                      {t('startSimulationCaps')}
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {interviewContent && view === null && (
        <div className="ui-list-page">
          <section>
            <h2 className="ui-list-heading">{t('journeyPrepPractice')}</h2>
            <nav className="ui-card" aria-label={t('journeyPrepPractice')}>
              <TopicRow
                icon={MessageSquare}
                label={t('journeyPrepChat')}
                note={chatMode === 'interview' ? `${t('interviewMode')} · ${roleLabel}` : t('questionsMode')}
                onOpen={() => onOpenScreen('chat')}
              />
              <TopicRow
                icon={FileText}
                label={t('journeyPrepGuide')}
                note="Estratégia personalizada de entrevista"
                onOpen={() => onOpenScreen('guide')}
              />
            </nav>
          </section>
        </div>
      )}

      {interviewContent && view === 'guide' && (
        <div className="ui-list-page">
          <section>
            <div className="ui-card ui-card--padded">
              <div className="prose dark:prose-invert max-w-none text-xs text-muted-foreground leading-relaxed">
                <ChatMarkdown components={markdownComponents}>{interviewContent}</ChatMarkdown>
              </div>
            </div>
          </section>
          <section>
            <div className="ui-card">
              <button
                type="button"
                className="ui-list-row"
                title={t('restartSimulation')}
                onClick={() => {
                  void prepTurn.resetConversation();
                  if (setInterviewContent) {
                    setInterviewContent(null);
                  }
                  setMessages([]);
                  void persistInterviewChat([]).catch((error) => {
                    console.error('Error clearing interview chat:', error);
                  });
                  clearStarredMessages();
                  onOpenScreen(null);
                  addToast(t('toastSimulationRestartedLong'), 'info');
                }}
              >
                <RotateCcw className="ui-list-icon" aria-hidden="true" />
                <span className="ui-list-main ui-list-title">{t('restartSimulation')}</span>
              </button>
              <button
                type="button"
                className="ui-list-row"
                title={t('copyGuide')}
                onClick={() => {
                  navigator.clipboard.writeText(interviewContent);
                  addToast('Guia copiado!', 'success');
                }}
              >
                <Copy className="ui-list-icon" aria-hidden="true" />
                <span className="ui-list-main ui-list-title">{t('copyGuide')}</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {interviewContent && view === 'chat' && (
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            className={isExpanded ? "pf-fullscreen" : "journey-panel"}
          >
            {/* The header of the panel's two chats (components/ai/PanfiloChat): Panfilo.ai in the centre,
                the mode under it, and "…" for the mode picker, the starred filter, full screen and restart.
                Back appears in full screen, to leave it. */}
            <PanfiloChatHeader
              title="Panfilo.ai"
              subtitle={chatMode === 'interview'
                ? `${t('interviewMode')} · ${roleLabel}`
                : t('questionsMode')}
              busy={isSendingMessage}
              floating={isExpanded}
              onBack={isExpanded ? () => setIsExpanded(false) : undefined}
              backLabel={t('minimize')}
              menuLabel={t('moreOptions')}
              menuItems={[
                {
                  key: 'mode',
                  label: t('conversationMode'),
                  icon: <Sparkles size={18} />,
                  onSelect: () => setShowConversationSettings(true),
                },
                {
                  key: 'starred',
                  label: showStarredOnly ? (t('showAllMessages') || 'Mostrar todas as mensagens') : (t('showStarredOnly') || 'Mostrar só marcadas com estrela'),
                  icon: <Star size={18} className={showStarredOnly ? 'fill-current' : ''} />,
                  active: showStarredOnly,
                  onSelect: () => setShowStarredOnly((v) => !v),
                },
                {
                  key: 'expand',
                  label: isExpanded ? t('minimize') : t('expand'),
                  icon: isExpanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />,
                  onSelect: () => setIsExpanded(!isExpanded),
                },
                {
                  key: 'restart',
                  label: t('restartSimulationShort'),
                  icon: <RotateCcw size={18} />,
                  disabled: isSendingMessage,
                  onSelect: () => {
                    void prepTurn.resetConversation();
                    const initialMessages: ChatBubble[] = [{
                      id: crypto.randomUUID(),
                      role: 'assistant',
                      content: getInitialMessage(chatRole, chatMode),
                    }];
                    setMessages(initialMessages);
                    void persistInterviewChat(initialMessages).catch((error) => {
                      console.error('Error resetting interview chat:', error);
                    });
                    clearStarredMessages();
                    addToast(t('toastSimulationRestarted'), 'info');
                  },
                },
              ]}
            />

            {/* Conversation Mode + Interlocutor — a dialog of rows, the chosen one marked with a check. */}
            <AnimatePresence>
              {showConversationSettings && (
                <div
                  className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-4"
                  onClick={() => setShowConversationSettings(false)}
                >
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="absolute inset-0 bg-black/80 backdrop-blur-sm"
                  />
                  <motion.div
                    initial={{ y: "100%", opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: "100%", opacity: 0 }}
                    transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                    onClick={(e) => e.stopPropagation()}
                    className="ui-liquid-dialog relative w-full sm:max-w-sm overflow-hidden"
                  >
                    <div className="ui-sheet-head">
                      <h3 className="ui-section-label">{t('conversationMode')}</h3>
                      <button
                        type="button"
                        onClick={() => setShowConversationSettings(false)}
                        className="ui-control"
                        aria-label={t('close')}
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div className="px-[14px] pb-[14px]">
                      <div>
                        <ChoiceRow
                          icon={Mic}
                          label={t('interviewMode')}
                          chosen={chatMode === 'interview'}
                          onChoose={() => { handleModeChange('interview'); setShowConversationSettings(false); }}
                        />
                        <ChoiceRow
                          icon={MessageSquare}
                          label={t('questionsMode')}
                          chosen={chatMode === 'doubts'}
                          onChoose={() => { handleModeChange('doubts'); setShowConversationSettings(false); }}
                        />
                      </div>

                      <h4 className="ui-section-label">{t('interlocutorLabel')}</h4>
                      <div>
                        <ChoiceRow
                          icon={Shield}
                          label={t('immigration')}
                          chosen={chatMode === 'interview' && chatRole === 'emigration_agent'}
                          disabled={chatMode !== 'interview'}
                          title={chatMode !== 'interview' ? "Disponível apenas no Modo Entrevista" : "Agente de Imigração"}
                          onChoose={() => { handleRoleChange('emigration_agent'); setShowConversationSettings(false); }}
                        />
                        <ChoiceRow
                          icon={Building}
                          label={t('embassy')}
                          chosen={chatMode === 'interview' && chatRole === 'embassy_agent'}
                          disabled={chatMode !== 'interview'}
                          title={chatMode !== 'interview' ? "Disponível apenas no Modo Entrevista" : "Agente da Embaixada"}
                          onChoose={() => { handleRoleChange('embassy_agent'); setShowConversationSettings(false); }}
                        />
                        <ChoiceRow
                          icon={LifeBuoy}
                          label={t('asylum')}
                          chosen={chatMode === 'interview' && chatRole === 'asylum_agent'}
                          disabled={chatMode !== 'interview'}
                          title={chatMode !== 'interview' ? "Disponível apenas no Modo Entrevista" : "Oficial de Elegibilidade de Asilo"}
                          onChoose={() => { handleRoleChange('asylum_agent'); setShowConversationSettings(false); }}
                        />
                      </div>
                    </div>
                  </motion.div>
                </div>
              )}
            </AnimatePresence>

            {/* Balões da Conversa */}
            <div ref={chatFollow.setList} onScroll={chatFollow.onScroll} className={`panfilo-chat flex flex-col gap-6 overflow-y-auto bg-background px-4 py-6 sm:px-6 no-scrollbar ${
              isExpanded ? 'flex-grow flex-1 min-h-0' : 'min-h-[300px] max-h-[450px]'
            }`}>
              {showStarredOnly && messages.filter((m) => starredIds.has(m.id)).length === 0 && (
                <p className="text-center text-xs text-muted-foreground font-semibold py-6">
                  {t('noStarredMessages') || 'Ainda não marcou nenhuma mensagem com estrela.'}
                </p>
              )}
              {messages.map((msg, index) => {
                const isUser = msg.role === 'user';
                const isStarred = starredIds.has(msg.id);
                if (showStarredOnly && !isStarred) return null;
                const { cleanContent, correctAnswer, requestsDocument } = isUser
                  ? { cleanContent: msg.content, correctAnswer: null, requestsDocument: false }
                  : parseMessageContent(msg.content);
                // The hardcoded first message always asks for a document in
                // interview mode (see getInitialMessage) but predates the
                // [REQUEST_DOCUMENT] tag, so it's flagged here instead.
                const showDocButton = !isUser && (requestsDocument || (index === 0 && chatMode === 'interview'));
                const pickableDocuments = documents.filter(d => !!d.image_url);

                return (
                  <div
                    key={msg.id}
                    className={`w-full ${isUser ? 'flex justify-end' : ''} ${isUser && isExpanded ? 'mx-auto max-w-3xl' : ''}`}
                  >
                    <div
                      className={`${
                        isUser
                          ? 'max-w-[88%] sm:max-w-[76%] rounded-2xl rounded-br-md bg-surface-2 px-4 py-3 text-foreground'
                          : 'group relative mx-auto w-full max-w-3xl text-foreground'
                      }`}
                    >
                      {!isUser && (
                        <PanfiloAnswerHeader
                          name={chatMode === 'interview'
                            ? chatRole === 'emigration_agent'
                              ? 'Agente de Imigração'
                              : chatRole === 'embassy_agent'
                                ? 'Agente Consular'
                                : 'Oficial de Asilo'
                            : 'Panfilo.ai'}
                        />
                      )}
                      <div className={`prose dark:prose-invert max-w-none prose-headings:text-foreground prose-strong:text-foreground prose-p:my-0 prose-p:text-foreground prose-li:my-1 prose-li:text-foreground ${
                        isUser ? 'pf-question text-foreground' : 'pf-answer text-foreground'
                      }`}>
                        <ChatMarkdown components={markdownComponents}>{cleanContent}</ChatMarkdown>
                      </div>

                      {/* Thin, red, expandable correctness feedback bar */}
                      {!isUser && correctAnswer && (
                        <FeedbackBar correctAnswer={correctAnswer} />
                      )}

                      {/* Lets the candidate hand over a real document from the
                          Documentos tab instead of describing it in words. */}
                      {showDocButton && (
                        <div className="mt-3 pt-3 border-t border-border/30">
                          <button
                            type="button"
                            onClick={() => setDocPickerOpenFor(docPickerOpenFor === index ? null : index)}
                            disabled={isSendingMessage}
                            className="ui-chip disabled:opacity-40"
                          >
                            <Paperclip size={14} /> {t('selectDocument')}
                          </button>

                          {docPickerOpenFor === index && (
                            <div className="ui-card mt-2">
                              {pickableDocuments.length === 0 ? (
                                <div className="ui-list-row"><span className="ui-list-main ui-list-desc">{t('noDocumentsAvailable')}</span></div>
                              ) : (
                                pickableDocuments.map(doc => (
                                  <button
                                    key={doc.id}
                                    type="button"
                                    onClick={() => handleDocumentSelected(doc)}
                                    disabled={isSendingMessage}
                                    className="ui-list-row disabled:opacity-50"
                                  >
                                    <FileText className="ui-list-icon" aria-hidden="true" />
                                    <span className="ui-list-main ui-list-title">{doc.title}</span>
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Copy, read aloud, star — under each answer, once it is written. */}
                      {!isUser && !(isSendingMessage && index === messages.length - 1) && (
                        <PanfiloMessageActions id={msg.id} text={cleanContent} starred={isStarred} onToggleStar={() => handleToggleStar(msg.id)} />
                      )}
                    </div>
                  </div>
                );
              })}

              {prepAd && (
                <div className="mx-auto w-full max-w-3xl">
                  <CompactAdCard key={prepAd.slotKey} choice={prepAd} viewerId={user?.id ?? null} label={t('adsSponsoredPartner')} onNotRelevant={prepAds.notRelevant} />
                </div>
              )}

              {isSendingDocument && (
                <div className="mx-auto flex w-full max-w-3xl animate-pulse items-center gap-3 py-2 text-xs text-muted-foreground">
                  <PanfiloAvatar className="h-7 w-7 shrink-0 border border-border" />
                  <div className="flex items-center gap-2">
                    <RefreshCw size={12} className="animate-spin" />
                    <span>{t('analyzingDocumentEllipsis')}</span>
                  </div>
                </div>
              )}

              {awaitingFirstToken && !isSendingDocument && (
                <div className="mx-auto flex w-full max-w-3xl animate-pulse items-center gap-3 py-2 text-xs text-muted-foreground">
                  <PanfiloAvatar className="h-7 w-7 shrink-0 border border-border" />
                  <div className="flex items-center gap-2">
                    <RefreshCw size={12} className="animate-spin" />
                    <span>{t('panfiloIsResponding')}</span>
                  </div>
                </div>
              )}

              {/* The question did not get its answer, even after the automatic retries (or the
                  conversation could not be read): why, in red, and what can be done. */}
              <AssistantTurnNotice
                failure={prepTurn.loadFailed ? CONVERSATION_LOAD_FAILURE : prepTurn.failure}
                onRetry={prepTurn.loadFailed ? () => void prepTurn.load().then(showConversation) : prepTurn.retry}
              />

              {/* Stands in for the reply that was refused, right where it would have appeared. */}
              <AiLimitInlineNotice limitError={prepTurn.limitError} />
            </div>

            <AiUsageBanner usage={aiUsage} limitError={prepTurn.limitError} onDismissLimitError={prepTurn.dismissLimit} />

            <PanfiloComposer
              value={inputMessage}
              onChange={setInputMessage}
              onSend={() => void handleSendMessage()}
              sending={isSendingMessage}
              sendDisabled={isSendingMessage || prepTurn.loadFailed || !inputMessage.trim()}
              placeholder={
                chatMode === 'interview'
                  ? 'Escreva a sua resposta à pergunta do agente...'
                  : 'Escreva a sua pergunta ou dúvida sobre o processo...'
              }
              status={isSendingMessage ? t('panfiloWritingStatus') : null}
              usage={aiUsage}
              safeAreaBottom={isExpanded}
            />
          </motion.div>
      )}
    </motion.div>
  );
};
