import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { AiLimitError } from '../lib/aiClient';
import type { AiUsageStatus } from '../lib/aiUsageClient';
import {
  AssistantError,
  deleteAssistantConversation,
  getJourneyConversation,
  isAssistantOff,
  refreshAssistantSession,
  streamAssistantTurn,
  toAssistantError,
  type AssistantProposal,
  type AssistantTurnIds,
  type AssistantTurnOptions,
  type JourneyAssistant,
} from '../lib/aiAssistantClient';
import { cancelAiRequest, hasActiveAiRequest, startAiRequest } from '../lib/aiRequestCoordinator';
import { runWithRetries, turnFailureOf, type TurnFailure } from '../lib/assistantTurnRetry';

/**
 * The turns of one journey chat (the Painel de Viagem's Panfilo.ai, the interview simulation): the
 * question on screen at once, the answer painted as it streams, and a failure handled by the rules
 * of assistantTurnRetry.ts — the same question sent again under the same clientMessageId, which
 * the server answers from what it stored when it had answered it already — until the question is
 * answered or the chat says why not, in red, right where the answer would have been.
 *
 * A turn outlives the page: it runs in aiRequestCoordinator, and what it shows lives here, per
 * conversation. Leaving and coming back finds the question again — with its answer still being
 * written into the chat on screen, or with the failure and its button — never a question gone.
 */

export interface ChatBubble {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

/** Which backend answers this chat: the server decides (404 "assistant_off" ⇒ 'legacy', the /api/chat path). */
export type AssistantEngine = 'unknown' | 'v2' | 'legacy';

/** A question waiting for its answer, or one that did not get it. Its bubble's id is the turn's clientMessageId. */
export interface PendingTurn {
  question: ChatBubble;
  /** The conversation the question was asked in, ending with it. */
  conversation: ChatBubble[];
  /** The interview simulation: the journey document handed to the officer. */
  documentId?: string;
  /**
   * Vacancy UUID for a CV-for-job ask — sent to the Worker as `jobId` only.
   * Never put in the chat bubble; the member sees the job title in `question.content`.
   */
  jobId?: string;
  /**
   * The panel chat: Panfilo's own word on a specialist's answer (src/lib/panfiloUpdates.ts). Its
   * question is the server's and hidden; when it cannot be said, nothing is shown — no failure, no limit.
   */
  panfiloEvent?: { recipientId: string };
}

export interface TurnIo {
  signal: AbortSignal;
  onToken: (token: string) => void;
}

export interface AssistantTurnConfig {
  /** One turn at a time per conversation, in aiRequestCoordinator. */
  requestKey: string;
  kind: JourneyAssistant;
  language: string;
  setMessages: Dispatch<SetStateAction<ChatBubble[]>>;
  /** The interview simulation's persona and mode. */
  interview?: AssistantTurnOptions['interview'];
  /** The /api/chat path, for an account the server keeps off v2: the answer, streamed through `onToken`. */
  legacy: (pending: PendingTurn, io: TurnIo) => Promise<string>;
  onUsage: (usage: AiUsageStatus) => void;
  /** The plan changes Panfilo proposes in the panel chat: the cards the member confirms, under the answer that proposed them. */
  proposals?: { add: (items: AssistantProposal[], messageId: string) => void };
  /** Once the server says v2 is off for this account, before the /api/chat answer. */
  onLegacy?: (pending: PendingTurn) => Promise<void>;
  /** Once the answer is final and on screen; a failure here never turns the answer into one. */
  afterAnswer?: (messages: ChatBubble[], answer: string, pending: PendingTurn) => Promise<void>;
}

export type LoadedConversation = { engine: 'legacy' } | { engine: 'v2'; messages: ChatBubble[] };

interface TurnView {
  sending: boolean;
  awaitingFirstToken: boolean;
  pending: PendingTurn | null;
  failure: TurnFailure | null;
  limitError: AiLimitError | null;
  /** The conversation could not be read: the chat says so and sends nothing until it is. */
  loadFailed: boolean;
}

interface TurnSession {
  view: TurnView;
  listeners: Set<() => void>;
  engine: RefObject<AssistantEngine>;
  conversationId: RefObject<string | null>;
  /** A reset's deletion of the server conversation: the next question waits for it. */
  pendingReset: Promise<void>;
  /** Bumped by every turn and every reset: a turn that is no longer the current one writes nothing. */
  generation: number;
  /** The chat on screen now, if any: where an answer is painted and whose callbacks it calls. */
  chat: RefObject<AssistantTurnConfig> | null;
}

const IDLE_VIEW: TurnView = { sending: false, awaitingFirstToken: false, pending: null, failure: null, limitError: null, loadFailed: false };
const sessions = new Map<string, TurnSession>();

function sessionFor(key: string): TurnSession {
  let session = sessions.get(key);
  if (!session) {
    session = {
      view: IDLE_VIEW,
      listeners: new Set(),
      engine: { current: 'unknown' },
      conversationId: { current: null },
      pendingReset: Promise.resolve(),
      generation: 0,
      chat: null,
    };
    sessions.set(key, session);
  }
  return session;
}

function setView(session: TurnSession, patch: Partial<TurnView>): void {
  const previous = session.view;
  let changed = false;
  for (const key of Object.keys(patch) as Array<keyof TurnView>) {
    if (previous[key] !== patch[key]) {
      changed = true;
      break;
    }
  }
  if (!changed) return;
  session.view = { ...previous, ...patch };
  session.listeners.forEach((listener) => listener());
}

/** The messages with this answer in them: replaced where it already is, else right after the conversation it answers. */
export function withAnswer(messages: ChatBubble[], conversation: ChatBubble[], answer: ChatBubble): ChatBubble[] {
  const index = messages.findIndex((message) => message.id === answer.id);
  if (index === -1) return [...conversation, answer];
  const next = [...messages];
  next[index] = answer;
  return next;
}

/** A question without its answer stays on screen: added at the end when something put the messages back without it. */
export function withQuestion(messages: ChatBubble[], question: ChatBubble): ChatBubble[] {
  return messages.some((message) => message.id === question.id) ? messages : [...messages, question];
}

interface Answer {
  ids: AssistantTurnIds | null;
  answerId: string;
  text: string;
}

/**
 * How a streamed answer reaches the screen. Text arrives in bursts — a provider's chunk, the rest of
 * an answer once its tools ran, a whole answer at once — and painted as it came it jumped forward in
 * clumps. Each frame shows this share of what arrived and is not on screen yet (at least
 * REVEAL_MIN_CHARS), so the answer flows at the pace it comes in and catches up within a moment.
 */
const REVEAL_SHARE = 1 / 6;
const REVEAL_MIN_CHARS = 3;
/** The longest a finished answer waits for its last words to be revealed (a hidden tab has no frames). */
const REVEAL_FINISH_MS = 1_500;

/** One question, asked until it is answered or the rules stop it. Resolves with how the chat looks once it is over. */
async function runTurn(session: TurnSession, pending: PendingTurn, generation: number, signal: AbortSignal, asker: RefObject<AssistantTurnConfig>): Promise<Partial<TurnView>> {
  // The chat on screen now (mounted again, perhaps, since the question was asked), else the one
  // that asked: an answer is finished and its work done even when nobody is looking.
  const chat = () => session.chat?.current ?? asker.current;
  const isCurrent = () => session.generation === generation;
  const paint = (next: SetStateAction<ChatBubble[]>) => {
    if (isCurrent()) chat().setMessages(next);
  };
  const show = (patch: Partial<TurnView>) => {
    if (isCurrent()) setView(session, patch);
  };

  // The plan changes proposed on the way, by the server answer that proposed them: shown once, under that
  // answer, when it is on screen whole — cards that came before its first word pushed it down as they
  // landed. A replayed answer carries the id it was stored under, and so finds the cards a broken attempt
  // received for it; a re-run answer (nothing was stored) has an id of its own, and only its own cards —
  // a failed attempt's tokens stay valid for minutes, and showing them too made two of one change.
  const cardsByAnswer = new Map<string, AssistantProposal[]>();

  // null: an event turn with nothing (any more) to say.
  const attempt = async (): Promise<Answer | null> => {
    const config = chat();
    let answerId: string = crypto.randomUUID();
    let text = '';
    // How much of `text` is on screen (REVEAL_SHARE), and whether a frame is due to show more.
    let shown = 0;
    let revealing = false;
    let frame: number | null = null;
    let revealed: (() => void) | null = null;
    // The server said tools are running after the words written so far: "a pensar" once they are all on screen.
    let working = false;
    // The officer reading a handed-over document answers in one piece: nothing to paint before it is whole.
    const streams = !pending.documentId;
    const nextFrame = () => {
      revealing = true;
      frame = window.requestAnimationFrame(() => {
        revealing = false;
        reveal();
      });
    };
    const reveal = () => {
      shown = Math.min(text.length, shown + Math.max(REVEAL_MIN_CHARS, Math.ceil((text.length - shown) * REVEAL_SHARE)));
      // Never half of a character written as two code units (an emoji).
      const last = text.charCodeAt(shown - 1);
      if (shown < text.length && last >= 0xd800 && last <= 0xdbff) shown += 1;
      paint((messages) => withAnswer(messages, pending.conversation, { id: answerId, role: 'assistant', content: text.slice(0, shown) }));
      if (shown < text.length) {
        nextFrame();
        return;
      }
      if (working) show({ awaitingFirstToken: true });
      revealed?.();
    };
    const onToken = (token: string) => {
      text += token;
      if (!streams) return;
      // Blank text is not the answer yet: neither a provider's leading blank lines (an empty Panfilo.ai
      // header took the place of "a pensar") nor the one the server puts before the words after the tools.
      if ((working || shown === 0) && !token.trim()) return;
      const resumed = working;
      working = false;
      // A frame is due: it takes the new text with it.
      if (revealing) return;
      if (shown === 0 || resumed) {
        // The first words — or the first after the tools — take the place of "a pensar" in the same update.
        show({ awaitingFirstToken: false });
        reveal();
      } else {
        nextFrame();
      }
    };
    // `active` false: the tools ran and nothing more is written (the answer ends on the words above).
    const onWorking = (active: boolean) => {
      working = active;
      if (streams && shown > 0 && !revealing) show({ awaitingFirstToken: active });
    };
    // The answer is in: its last words are revealed before it is shown whole, so it never jumps at the end.
    const finishReveal = async () => {
      if (revealing) {
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, REVEAL_FINISH_MS);
          revealed = () => {
            window.clearTimeout(timer);
            resolve();
          };
        });
      }
      if (working) {
        working = false;
        show({ awaitingFirstToken: false });
      }
    };
    show({ awaitingFirstToken: true });
    try {
      if (session.engine.current !== 'legacy') {
        try {
          const turn = await streamAssistantTurn({
            assistant: config.kind,
            message: pending.question.content,
            clientMessageId: pending.question.id,
            language: config.language,
            signal,
            onToken,
            onWorking,
            onStart: (ids) => {
              answerId = ids.assistantMessageId;
              session.conversationId.current = ids.conversationId;
            },
            onUsage: (usage) => chat().onUsage(usage),
            // `start` always comes before any proposal: answerId is this server answer's own id here.
            ...(config.proposals ? { onProposals: (items: AssistantProposal[]) => { cardsByAnswer.set(answerId, [...(cardsByAnswer.get(answerId) ?? []), ...items]); } } : {}),
            ...(config.interview ? { interview: config.interview } : {}),
            ...(pending.documentId ? { documentId: pending.documentId } : {}),
            ...(pending.jobId ? { jobId: pending.jobId } : {}),
            ...(pending.panfiloEvent ? { panfiloEvent: pending.panfiloEvent } : {}),
          });
          session.engine.current = 'v2';
          if (!turn) return null;
          await finishReveal();
          return { ids: turn, answerId, text: turn.text };
        } catch (error) {
          if (!isAssistantOff(error)) throw error;
          // v2 is off for this account: this chat answers through /api/chat from now on.
          session.engine.current = 'legacy';
          // /api/chat has no event turn: the specialist's answer stays on its card.
          if (pending.panfiloEvent) return null;
          await config.onLegacy?.(pending);
        }
      }
      if (pending.panfiloEvent) return null;
      const legacyText = await config.legacy(pending, { signal, onToken });
      if (!legacyText.trim()) throw new AssistantError('empty');
      await finishReveal();
      return { ids: null, answerId, text: legacyText };
    } catch (error) {
      // A failed attempt leaves nothing behind: its half answer goes.
      paint((messages) => messages.filter((message) => message.id !== answerId));
      throw error;
    } finally {
      if (revealing && frame !== null) window.cancelAnimationFrame(frame);
    }
  };

  const finished = { sending: false, awaitingFirstToken: false };
  // An event turn that says nothing leaves nothing: its hidden question goes, and no row or banner takes its place.
  const quiet = (): Partial<TurnView> => {
    paint((messages) => messages.filter((message) => message.id !== pending.question.id));
    return { ...finished, pending: null };
  };
  const stop = (error: AssistantError): Partial<TurnView> => {
    if (pending.panfiloEvent) return quiet();
    // The question stays where it was asked, with what stopped it: the limit banner, or the row.
    paint((messages) => withQuestion(messages, pending.question));
    if (error.limitError) return { ...finished, failure: null, limitError: error.limitError };
    return { ...finished, failure: turnFailureOf(error, Date.now()), limitError: null };
  };

  try {
    // A reset deletes the server's conversation first: a question never lands in the one being deleted.
    await session.pendingReset;
    const outcome = await runWithRetries(attempt, { signal, refreshSession: refreshAssistantSession });
    // A reset or a new conversation while the last words were being revealed: this answer is over.
    if (signal.aborted || !isCurrent()) return { ...finished, pending: null };
    if (!('answer' in outcome)) return stop(outcome.error);
    if (!outcome.answer) return quiet();
    const { ids, answerId, text } = outcome.answer;
    // The ids the server stored: the bubbles' own on a first answer, the original ones on a replay.
    const messages: ChatBubble[] = [
      ...pending.conversation.map((message) => (ids && message.id === pending.question.id ? { ...message, id: ids.userMessageId } : message)),
      { id: answerId, role: 'assistant', content: text },
    ];
    paint(messages);
    const cards = cardsByAnswer.get(answerId) ?? [];
    if (cards.length > 0) chat().proposals?.add(cards, answerId);
    try {
      await chat().afterAnswer?.(messages, text, pending);
    } catch (error) {
      console.error('Panfilo.ai: the work after an answer failed:', error);
    }
    return { ...finished, pending: null, failure: null, limitError: null };
  } catch (error) {
    return signal.aborted ? { ...finished, pending: null } : stop(toAssistantError(error));
  }
}

export function useAssistantTurn(config: AssistantTurnConfig) {
  const key = config.requestKey;
  const session = sessionFor(key);
  // Always the latest render's config: a turn reads its callbacks when it calls them.
  const chat = useRef(config);
  chat.current = config;

  const subscribe = useCallback((listener: () => void) => {
    session.listeners.add(listener);
    return () => {
      session.listeners.delete(listener);
    };
  }, [session]);
  const view = useSyncExternalStore(subscribe, () => session.view);

  useEffect(() => {
    session.chat = chat;
    // Back on a chat whose question is still waiting, or failed while the member was away.
    const pending = session.view.pending;
    if (pending) chat.current.setMessages((messages) => withQuestion(messages, pending.question));
    return () => {
      if (session.chat === chat) session.chat = null;
    };
  }, [session]);

  const start = useCallback((pending: PendingTurn) => {
    session.generation += 1;
    const generation = session.generation;
    setView(session, { sending: true, awaitingFirstToken: true, pending, failure: null, limitError: null });
    chat.current.setMessages(pending.conversation);
    const request = startAiRequest(key, (signal) => runTurn(session, pending, generation, signal, chat));
    // Written once the coordinator has let the turn go, so the chat takes its next question at once.
    void request.promise.then((last) => {
      if (session.generation === generation) setView(session, last);
    });
  }, [session, key]);

  /** Asks a new question; false when the chat cannot take one now (an answer on its way, a conversation not read). */
  const send = useCallback((pending: PendingTurn): boolean => {
    const current = session.view;
    if (current.sending || current.loadFailed || hasActiveAiRequest(key)) return false;
    // A question still without its answer was never stored: the new one takes its place.
    const unanswered = current.pending?.question.id;
    start(unanswered ? { ...pending, conversation: pending.conversation.filter((message) => message.id !== unanswered) } : pending);
    return true;
  }, [session, key, start]);

  /** The question that did not get its answer, sent again under the same clientMessageId. */
  const retry = useCallback(() => {
    const { pending, sending } = session.view;
    if (!pending || sending || hasActiveAiRequest(key)) return;
    start(pending);
  }, [session, key, start]);

  /**
   * A new conversation: the answer on its way is cancelled and the server's copy deleted — the
   * next question waits for that. Resolves when it is deleted (rejects if it could not be).
   */
  const resetConversation = useCallback((): Promise<void> => {
    session.generation += 1;
    cancelAiRequest(key);
    setView(session, { sending: false, awaitingFirstToken: false, pending: null, failure: null, limitError: null });
    const conversationId = session.conversationId.current;
    session.conversationId.current = null;
    const deletion = conversationId ? deleteAssistantConversation(conversationId) : Promise.resolve();
    session.pendingReset = deletion.catch((error) => console.error('Panfilo.ai: the conversation could not be deleted:', error));
    return deletion;
  }, [session, key]);

  /** The messages to show, with the question still waiting for its answer kept among them. */
  const keepPending = useCallback((messages: ChatBubble[]): ChatBubble[] => {
    const pending = session.view.pending;
    return pending ? withQuestion(messages, pending.question) : messages;
  }, [session]);

  /** The server's conversation for this chat; null when it could not be read (the chat then says so). */
  const load = useCallback(async (): Promise<LoadedConversation | null> => {
    setView(session, { loadFailed: false });
    try {
      const result = await getJourneyConversation(chat.current.kind);
      if (!('conversation' in result)) {
        session.engine.current = 'legacy';
        return { engine: 'legacy' };
      }
      session.engine.current = 'v2';
      session.conversationId.current = result.conversation?.id ?? null;
      const stored = result.conversation?.messages ?? [];
      const messages = stored.map(({ id, role, content }) => ({ id, role, content }));
      // Open cards travel with the answers: redraw every form the member had not confirmed yet.
      for (const message of stored) {
        if (message.role === 'assistant' && message.proposals && message.proposals.length > 0) {
          chat.current.proposals?.add(message.proposals, message.id);
        }
      }
      return { engine: 'v2', messages: keepPending(messages) };
    } catch (error) {
      console.warn('Panfilo.ai: the conversation could not be read:', error);
      setView(session, { loadFailed: true });
      return null;
    }
  }, [session, keepPending]);

  const dismissLimit = useCallback(() => setView(session, { limitError: null }), [session]);

  // Stable identity across renders that only re-read the same view snapshot — callers
  // (PanfiloJourneyKeepAlive) must not put a fresh object into effect deps every time.
  return useMemo(
    () => ({ ...view, engineRef: session.engine, send, retry, resetConversation, keepPending, load, dismissLimit }),
    [view, session.engine, send, retry, resetConversation, keepPending, load, dismissLimit],
  );
}
