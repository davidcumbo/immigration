// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssistantProposal, AssistantTurnOptions, AssistantTurnResult, getJourneyConversation as GetConversation } from '../lib/aiAssistantClient';

const mocks = vi.hoisted(() => ({
  stream: vi.fn<(options: AssistantTurnOptions) => Promise<AssistantTurnResult | null>>(),
  load: vi.fn<typeof GetConversation>(),
  remove: vi.fn<(id: string) => Promise<void>>(async () => {}),
  refresh: vi.fn<() => Promise<boolean>>(async () => true),
}));
vi.mock('../lib/supabase', () => ({ supabase: { auth: {} } }));
vi.mock('../lib/aiAssistantClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/aiAssistantClient')>()),
  streamAssistantTurn: mocks.stream,
  getJourneyConversation: mocks.load,
  deleteAssistantConversation: mocks.remove,
  refreshAssistantSession: mocks.refresh,
}));

import { AiLimitError } from '../lib/aiClient';
import { AssistantError } from '../lib/aiAssistantClient';
import { TURN_RETRY } from '../lib/assistantTurnRetry';
import { useAssistantTurn, type AssistantTurnConfig, type ChatBubble } from './useAssistantTurn';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** One chat on screen: its own messages, the hook's view of its turns. */
let chat: ReturnType<typeof useAssistantTurn>;
let shown: ChatBubble[] = [];
function Chat(props: Partial<AssistantTurnConfig> & { requestKey: string }) {
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  shown = messages;
  chat = useAssistantTurn({ kind: 'discovery', language: 'pt', setMessages, onUsage: () => {}, legacy: async () => 'Resposta pelo /api/chat.', ...props });
  return null;
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null = null;
function mount(props: Partial<AssistantTurnConfig> & { requestKey: string }) {
  host = document.createElement('div');
  document.body.appendChild(host);
  const created = createRoot(host);
  root = created;
  act(() => created.render(<Chat {...props} />));
}
function unmount() {
  const mounted = root;
  if (mounted) act(() => mounted.unmount());
  root = null;
  host?.remove();
}

const key = () => `test-chat:${crypto.randomUUID()}`;
const question = (content = 'Quero emigrar para Portugal'): ChatBubble => ({ id: crypto.randomUUID(), role: 'user', content });
const ask = (asked: ChatBubble) => {
  let started = false;
  act(() => { started = chat.send({ question: asked, conversation: [...shown, asked] }); });
  return started;
};
/** Lets every pending promise of the turn run (real timers). */
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
/** Moves the fake clock, letting the turn's promises run on the way. */
const elapse = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

/** The server answering: the ids it stores (the bubble's own for the question), then the text. */
const answers = (text: string, assistantMessageId = 'answer-1') => async (options: AssistantTurnOptions): Promise<AssistantTurnResult> => {
  const ids = { conversationId: 'conversation-1', userMessageId: options.clientMessageId, assistantMessageId };
  options.onStart?.(ids);
  options.onToken(text);
  return { ...ids, text };
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mocks.stream.mockReset();
  mocks.load.mockReset();
  mocks.remove.mockReset().mockImplementation(async () => {});
  mocks.refresh.mockReset().mockImplementation(async () => true);
  shown = [];
  // Frames run at once here: what a turn does is tested apart from how its text is revealed (below).
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 0; });
});

afterEach(() => {
  unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useAssistantTurn — an answer', () => {
  it('puts the question on screen at once, paints the answer, and keeps the ids the server stored', async () => {
    const stored = { conversationId: 'conversation-1', userMessageId: 'stored-question', assistantMessageId: 'stored-answer' };
    mocks.stream.mockImplementation(async (options) => {
      options.onStart?.(stored);
      options.onToken('Olá');
      return { ...stored, text: 'Olá, Ana.' };
    });
    mount({ requestKey: key() });
    const asked = question();
    expect(ask(asked)).toBe(true);
    expect(chat.sending).toBe(true);
    expect(shown).toEqual([asked]);

    await settle();
    // A replay arrives the same way: the ids of what the server stored are adopted, the bubble's included.
    expect(shown).toEqual([{ ...asked, id: 'stored-question' }, { id: 'stored-answer', role: 'assistant', content: 'Olá, Ana.' }]);
    expect(chat.sending).toBe(false);
    expect(chat.failure).toBeNull();
    expect(chat.pending).toBeNull();
    expect(mocks.stream.mock.calls[0][0]).toMatchObject({ assistant: 'discovery', message: asked.content, clientMessageId: asked.id, language: 'pt' });
  });

  it('does the page’s work once the answer is on screen, and a failure in it never fails the answer', async () => {
    mocks.stream.mockImplementation(answers('Feito.'));
    const afterAnswer = vi.fn(async () => { throw new Error('profile update failed'); });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mount({ requestKey: key(), afterAnswer });
    const asked = question();
    ask(asked);
    await settle();
    expect(afterAnswer).toHaveBeenCalledWith([asked, { id: 'answer-1', role: 'assistant', content: 'Feito.' }], 'Feito.', { question: asked, conversation: [asked] });
    expect(chat.failure).toBeNull();
    expect(shown.at(-1)).toMatchObject({ content: 'Feito.' });
  });

  it('refuses a second question while an answer is on its way — the page keeps the text typed', async () => {
    const answer = deferred<AssistantTurnResult>();
    mocks.stream.mockImplementation(() => answer.promise);
    mount({ requestKey: key() });
    expect(ask(question('primeira'))).toBe(true);
    expect(ask(question('segunda'))).toBe(false);
    await settle();
    expect(mocks.stream).toHaveBeenCalledTimes(1);
    expect(mocks.stream.mock.calls[0][0].message).toBe('primeira');
  });
});

describe('useAssistantTurn — how an answer reaches the screen', () => {
  it('reveals a burst over the next frames, says it is still working while tools run, and shows the answer whole only once revealed', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
    const nextFrame = () => act(() => { frames.shift()?.(0); });
    const allFrames = () => act(() => { while (frames.length > 0) frames.shift()!(0); });
    const reply = deferred<AssistantTurnResult>();
    let io!: AssistantTurnOptions;
    mocks.stream.mockImplementation((options) => {
      io = options;
      options.onStart?.({ conversationId: 'conversation-1', userMessageId: options.clientMessageId, assistantMessageId: 'answer-1' });
      return reply.promise;
    });
    mount({ requestKey: key() });
    ask(question());
    await settle();
    expect(chat.awaitingFirstToken).toBe(true);

    const burst = 'Vou ver os horários livres. '.repeat(10);
    act(() => io.onToken(burst));
    // The first words take the place of "a pensar" at once; the rest follows frame by frame.
    expect(chat.awaitingFirstToken).toBe(false);
    const first = shown.at(-1)!.content.length;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(burst.length);
    nextFrame();
    expect(shown.at(-1)!.content.length).toBeGreaterThan(first);
    allFrames();
    expect(shown.at(-1)!.content).toBe(burst);

    // Tools that end with nothing more to write: "a pensar", then the row goes at once, without waiting for the end.
    act(() => io.onWorking?.(true));
    expect(chat.awaitingFirstToken).toBe(true);
    act(() => io.onWorking?.(false));
    expect(chat.awaitingFirstToken).toBe(false);

    // Tools run after those words: "a pensar" again — the blank line the server sends first is not the
    // answer going on — until the words that follow the tools arrive.
    act(() => io.onWorking?.(true));
    expect(chat.awaitingFirstToken).toBe(true);
    act(() => io.onToken('\n\n'));
    expect(chat.awaitingFirstToken).toBe(true);
    act(() => io.onToken('Tenho segunda às 10h.'));
    expect(chat.awaitingFirstToken).toBe(false);

    // The answer is in before its last words are on screen: it is shown whole once they are, never in a jump.
    const whole = `${burst}\n\nTenho segunda às 10h.`;
    reply.resolve({ conversationId: 'conversation-1', userMessageId: 'stored-question', assistantMessageId: 'answer-1', text: whole });
    await settle();
    expect(chat.sending).toBe(true);
    allFrames();
    await settle();
    expect(shown.at(-1)).toEqual({ id: 'answer-1', role: 'assistant', content: whole });
    expect(chat.sending).toBe(false);
  });
});

describe('useAssistantTurn — blank text is not the answer yet', () => {
  it('keeps "a pensar" through a provider\'s leading blank lines, instead of an empty Panfilo.ai header', async () => {
    const reply = deferred<AssistantTurnResult>();
    let io!: AssistantTurnOptions;
    mocks.stream.mockImplementation((options) => {
      io = options;
      options.onStart?.({ conversationId: 'conversation-1', userMessageId: options.clientMessageId!, assistantMessageId: 'answer-1' });
      return reply.promise;
    });
    mount({ requestKey: key() });
    const asked = question();
    ask(asked);
    await settle();
    act(() => io.onToken('\n\n'));
    expect(chat.awaitingFirstToken).toBe(true);
    expect(shown).toEqual([asked]);
    act(() => io.onToken('Olá!'));
    expect(chat.awaitingFirstToken).toBe(false);
    expect(shown.at(-1)).toMatchObject({ id: 'answer-1', content: '\n\nOlá!' });
  });
});

describe('useAssistantTurn — trying again, by itself', () => {
  it('sends the question again once, quietly, under the same clientMessageId after the connection broke', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    mocks.stream.mockRejectedValueOnce(new AssistantError('network')).mockImplementationOnce(answers('Cheguei.'));
    mount({ requestKey: key() });
    const asked = question();
    ask(asked);
    await elapse(0);
    expect(mocks.stream).toHaveBeenCalledTimes(1);
    expect(chat.failure).toBeNull();
    expect(chat.sending).toBe(true);
    await elapse(TURN_RETRY.quickResendMs);
    expect(mocks.stream).toHaveBeenCalledTimes(2);
    expect(mocks.stream.mock.calls[1][0].clientMessageId).toBe(asked.id);
    expect(shown).toEqual([asked, { id: 'answer-1', role: 'assistant', content: 'Cheguei.' }]);
  });

  /** An attempt that receives its ids and a card, writes a little, and breaks. */
  const brokenAttempt = (proposal: AssistantProposal, broken: { promise: Promise<AssistantTurnResult> }) => (options: AssistantTurnOptions) => {
    options.onStart?.({ conversationId: 'conversation-1', userMessageId: options.clientMessageId, assistantMessageId: 'half-answer' });
    options.onProposals?.([proposal]);
    options.onToken('Meia resp');
    return broken.promise;
  };

  it('takes back the half answer of a failed attempt, and a replay of it shows its cards once, under the answer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const broken = deferred<AssistantTurnResult>();
    const proposal: AssistantProposal = { tool: 'create_or_update_task', summary: 'Criar a tarefa', args: {}, token: 'tok-1', expiresAt: 1 };
    // The server had stored the answer: the replay comes back under the id the broken attempt received.
    mocks.stream.mockImplementationOnce(brokenAttempt(proposal, broken)).mockImplementationOnce(answers('Inteira.', 'half-answer'));
    const proposals = { add: vi.fn() };
    mount({ requestKey: key(), proposals });
    const asked = question();
    ask(asked);
    await elapse(0);
    expect(shown).toEqual([asked, { id: 'half-answer', role: 'assistant', content: 'Meia resp' }]);
    // Never before the answer is on screen whole: cards that landed first pushed it down.
    expect(proposals.add).not.toHaveBeenCalled();

    broken.reject(new AssistantError('interrupted'));
    await elapse(0);
    expect(shown).toEqual([asked]);

    await elapse(TURN_RETRY.quickResendMs);
    expect(shown).toEqual([asked, { id: 'half-answer', role: 'assistant', content: 'Inteira.' }]);
    // A replayed answer carries no cards: the ones its broken attempt received are the ones shown.
    expect(proposals.add).toHaveBeenCalledTimes(1);
    expect(proposals.add).toHaveBeenCalledWith([proposal], 'half-answer');
  });

  it('shows a re-run answer only its own cards: the broken attempt\'s tokens stay valid, and would make two of one change', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const broken = deferred<AssistantTurnResult>();
    const stale: AssistantProposal = { tool: 'create_or_update_task', summary: 'Criar a tarefa "Marcar consulta"', args: { title: 'Marcar consulta' }, token: 'tok-1', expiresAt: 1, target: 'new:marcar consulta' };
    const fresh: AssistantProposal = { ...stale, summary: 'Criar a tarefa "Marcar a consulta no consulado"', args: { title: 'Marcar a consulta no consulado' }, token: 'tok-2', target: 'new:marcar a consulta no consulado' };
    mocks.stream
      .mockImplementationOnce(brokenAttempt(stale, broken))
      .mockImplementationOnce(async (options) => {
        const ids = { conversationId: 'conversation-1', userMessageId: options.clientMessageId, assistantMessageId: 'answer-2' };
        options.onStart?.(ids);
        options.onProposals?.([fresh]);
        options.onToken('Inteira.');
        return { ...ids, text: 'Inteira.' };
      });
    const proposals = { add: vi.fn() };
    mount({ requestKey: key(), proposals });
    ask(question());
    await elapse(0);
    broken.reject(new AssistantError('interrupted'));
    await elapse(TURN_RETRY.quickResendMs);
    expect(proposals.add).toHaveBeenCalledTimes(1);
    expect(proposals.add).toHaveBeenCalledWith([fresh], 'answer-2');
  });

  it('shows no card under a re-run answer that proposed nothing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const broken = deferred<AssistantTurnResult>();
    const stale: AssistantProposal = { tool: 'create_or_update_task', summary: 'Criar a tarefa', args: { title: 'x' }, token: 'tok-1', expiresAt: 1 };
    mocks.stream.mockImplementationOnce(brokenAttempt(stale, broken)).mockImplementationOnce(answers('Sem cartões.', 'answer-2'));
    const proposals = { add: vi.fn() };
    mount({ requestKey: key(), proposals });
    ask(question());
    await elapse(0);
    broken.reject(new AssistantError('interrupted'));
    await elapse(TURN_RETRY.quickResendMs);
    expect(shown.at(-1)).toMatchObject({ id: 'answer-2', content: 'Sem cartões.' });
    expect(proposals.add).not.toHaveBeenCalled();
  });

  it('does none of the work after an answer when the member reset the chat while its last words were revealed', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length; });
    const afterAnswer = vi.fn(async () => {});
    const burst = 'Uma resposta longa. '.repeat(80);
    mocks.stream.mockImplementation(async (options) => {
      const ids = { conversationId: 'conversation-1', userMessageId: options.clientMessageId, assistantMessageId: 'answer-1' };
      options.onStart?.(ids);
      options.onToken(burst);
      return { ...ids, text: burst };
    });
    mount({ requestKey: key(), afterAnswer });
    ask(question());
    await settle();
    expect(shown.at(-1)!.content.length).toBeLessThan(burst.length);
    act(() => { void chat.resetConversation(); });
    act(() => { while (frames.length > 0) frames.shift()!(0); });
    await settle();
    expect(afterAnswer).not.toHaveBeenCalled();
  });

  it('waits what the server says when another answer is being written, then asks again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(Math, 'random').mockReturnValue(0);
    mocks.stream
      .mockRejectedValueOnce(new AssistantError('busy', { status: 409, retryAfterMs: 3_000 }))
      .mockImplementationOnce(answers('Pronto.'));
    mount({ requestKey: key() });
    ask(question());
    await elapse(0);
    await elapse(2_999);
    expect(mocks.stream).toHaveBeenCalledTimes(1);
    expect(chat.failure).toBeNull();
    await elapse(1);
    expect(mocks.stream).toHaveBeenCalledTimes(2);
    expect(shown.at(-1)).toMatchObject({ content: 'Pronto.' });
  });

  it('refreshes the session once after a 401 and resends; without one, it asks the member to sign in', async () => {
    mocks.stream.mockRejectedValueOnce(new AssistantError('session', { status: 401 })).mockImplementationOnce(answers('Bem-vindo de volta.'));
    mount({ requestKey: key() });
    ask(question());
    await settle();
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(shown.at(-1)).toMatchObject({ content: 'Bem-vindo de volta.' });

    mocks.stream.mockRejectedValue(new AssistantError('session', { status: 401 }));
    mocks.refresh.mockImplementation(async () => false);
    ask(question('outra'));
    await settle();
    expect(chat.failure).toMatchObject({ messageKey: 'assistantErrorSession', action: 'signin' });
  });
});

describe('useAssistantTurn — when it stops', () => {
  it('shows the row with what stopped it, keeps the question, and its button asks it again under the same id', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    mocks.stream.mockRejectedValue(new AssistantError('upstream'));
    mount({ requestKey: key() });
    const asked = question();
    ask(asked);
    await elapse(0);
    await elapse(TURN_RETRY.slowResendMs);
    expect(mocks.stream).toHaveBeenCalledTimes(2);
    expect(chat.failure).toMatchObject({ messageKey: 'assistantErrorUnavailable', action: 'retry' });
    expect(chat.sending).toBe(false);
    expect(shown).toEqual([asked]);

    mocks.stream.mockReset().mockImplementation(answers('Agora sim.'));
    act(() => chat.retry());
    await elapse(0);
    expect(mocks.stream.mock.calls[0][0].clientMessageId).toBe(asked.id);
    expect(chat.failure).toBeNull();
    expect(shown).toEqual([asked, { id: 'answer-1', role: 'assistant', content: 'Agora sim.' }]);
  });

  it('hands a plan or credit limit to the usage banner instead of the row, and keeps the question', async () => {
    const limitError = new AiLimitError('Atingiste o limite.', {
      type: 'session', resetsAt: null, planCode: null, planName: null, sessionLimit: 10, weeklyLimit: 0, weeklyAdvancedLimit: 0, cost: 1, balance: 0,
    });
    mocks.stream.mockRejectedValue(new AssistantError('limit', { status: 429, limitError }));
    mount({ requestKey: key() });
    const asked = question();
    ask(asked);
    await settle();
    expect(chat.limitError).toBe(limitError);
    expect(chat.failure).toBeNull();
    expect(shown).toEqual([asked]);
    act(() => chat.dismissLimit());
    expect(chat.limitError).toBeNull();
  });

  it('gives a new question the place of one that never got its answer: it was never stored', async () => {
    mocks.stream.mockRejectedValueOnce(new AssistantError('compliance', { status: 423 })).mockImplementationOnce(answers('Respondida.'));
    mount({ requestKey: key() });
    const first = question('a primeira');
    ask(first);
    await settle();
    expect(chat.failure).toMatchObject({ messageKey: 'assistantErrorAccountLocked', action: 'none' });
    const second = question('a segunda');
    expect(ask(second)).toBe(true);
    await settle();
    expect(shown).toEqual([second, { id: 'answer-1', role: 'assistant', content: 'Respondida.' }]);
  });
});

describe('useAssistantTurn — Panfilo\'s word on a specialist\'s answer', () => {
  const event = (): ChatBubble => ({ id: crypto.randomUUID(), role: 'user', content: '[PANFILO_UPDATE]' });
  const tell = (asked: ChatBubble) => {
    let started = false;
    act(() => { started = chat.send({ question: asked, conversation: [...shown, asked], panfiloEvent: { recipientId: 'rec-1' } }); });
    return started;
  };
  const leftNothing = () => {
    expect(shown).toEqual([]);
    expect(chat.sending).toBe(false);
    expect(chat.pending).toBeNull();
    expect(chat.failure).toBeNull();
    expect(chat.limitError).toBeNull();
  };

  it('sends the event with the turn and paints the answer under its hidden question', async () => {
    mocks.stream.mockImplementation(answers('A Ana respondeu: 80 € por 45 minutos.'));
    mount({ requestKey: key() });
    const asked = event();
    expect(tell(asked)).toBe(true);
    await settle();
    expect(mocks.stream.mock.calls[0][0]).toMatchObject({ assistant: 'discovery', clientMessageId: asked.id, panfiloEvent: { recipientId: 'rec-1' } });
    expect(shown).toEqual([asked, { id: 'answer-1', role: 'assistant', content: 'A Ana respondeu: 80 € por 45 minutos.' }]);
  });

  it('leaves nothing behind when there is nothing to say or it cannot be said — no red row, no limit banner, never /api/chat', async () => {
    const legacy = vi.fn(async () => 'nunca');
    const onLegacy = vi.fn(async () => {});
    mount({ requestKey: key(), legacy, onLegacy });

    mocks.stream.mockResolvedValueOnce(null);
    tell(event());
    await settle();
    leftNothing();

    mocks.stream.mockRejectedValueOnce(new AssistantError('invalid', { status: 400 }));
    tell(event());
    await settle();
    leftNothing();

    const limitError = new AiLimitError('Atingiste o limite.', {
      type: 'session', resetsAt: null, planCode: null, planName: null, sessionLimit: 10, weeklyLimit: 0, weeklyAdvancedLimit: 0, cost: 1, balance: 0,
    });
    mocks.stream.mockRejectedValueOnce(new AssistantError('limit', { status: 429, limitError }));
    tell(event());
    await settle();
    leftNothing();

    // v2 off for this account: the specialist's answer stays on its card, now and on the next event.
    mocks.stream.mockRejectedValueOnce(new AssistantError('assistant_off', { status: 404 }));
    tell(event());
    await settle();
    leftNothing();
    tell(event());
    await settle();
    leftNothing();
    expect(legacy).not.toHaveBeenCalled();
    expect(onLegacy).not.toHaveBeenCalled();
  });
});

describe('useAssistantTurn — v2 off for this account', () => {
  it('answers through /api/chat from then on, after the page stores the question there', async () => {
    mocks.stream.mockRejectedValue(new AssistantError('assistant_off', { status: 404 }));
    const legacy = vi.fn(async (_pending: unknown, io: { onToken: (token: string) => void }) => {
      io.onToken('Pelo caminho antigo.');
      return 'Pelo caminho antigo.';
    });
    const onLegacy = vi.fn(async () => {});
    mount({ requestKey: key(), legacy, onLegacy });
    const asked = question();
    ask(asked);
    await settle();
    expect(onLegacy).toHaveBeenCalledWith({ question: asked, conversation: [asked] });
    expect(chat.engineRef.current).toBe('legacy');
    expect(shown.at(-1)).toMatchObject({ role: 'assistant', content: 'Pelo caminho antigo.' });

    ask(question('e agora?'));
    await settle();
    expect(mocks.stream).toHaveBeenCalledTimes(1);
    expect(legacy).toHaveBeenCalledTimes(2);
  });
});

describe('useAssistantTurn — leaving the page and coming back', () => {
  it('finds the question again, and the answer still on its way is written into the chat now on screen', async () => {
    const answer = deferred<AssistantTurnResult>();
    const requestKey = key();
    mocks.stream.mockImplementation((options) => {
      options.onStart?.({ conversationId: 'conversation-1', userMessageId: options.clientMessageId, assistantMessageId: 'answer-1' });
      return answer.promise;
    });
    mount({ requestKey });
    const asked = question();
    ask(asked);
    await settle();
    unmount();

    mount({ requestKey });
    expect(chat.sending).toBe(true);
    expect(shown).toEqual([asked]);
    answer.resolve({ conversationId: 'conversation-1', userMessageId: asked.id, assistantMessageId: 'answer-1', text: 'Ainda aqui.' });
    await settle();
    expect(shown).toEqual([asked, { id: 'answer-1', role: 'assistant', content: 'Ainda aqui.' }]);
    expect(chat.sending).toBe(false);
  });

  it('finds the question with its row when it failed while the member was away', async () => {
    const answer = deferred<AssistantTurnResult>();
    const requestKey = key();
    mocks.stream.mockImplementation(() => answer.promise);
    mount({ requestKey });
    const asked = question();
    ask(asked);
    await settle();
    unmount();
    answer.reject(new AssistantError('invalid', { status: 409, detail: 'Este documento ainda não tem ficheiro.' }));
    await settle();

    mount({ requestKey });
    expect(shown).toEqual([asked]);
    expect(chat.failure).toMatchObject({ messageKey: 'assistantErrorInvalid', detail: 'Este documento ainda não tem ficheiro.' });
  });
});

describe('useAssistantTurn — the conversation itself', () => {
  it('says when the conversation could not be read, and sends nothing until it is', async () => {
    mocks.load.mockRejectedValueOnce(new AssistantError('timeout'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount({ requestKey: key() });
    let loaded: unknown = 'not yet';
    await act(async () => { loaded = await chat.load(); });
    expect(loaded).toBeNull();
    expect(chat.loadFailed).toBe(true);
    expect(ask(question())).toBe(false);

    mocks.load.mockResolvedValueOnce({ available: true, conversation: { id: 'conversation-1', title: '', truncated: false, messages: [{ id: 'm1', role: 'assistant', content: 'Olá!', createdAt: 1 }] } });
    await act(async () => { loaded = await chat.load(); });
    expect(loaded).toEqual({ engine: 'v2', messages: [{ id: 'm1', role: 'assistant', content: 'Olá!' }] });
    expect(chat.loadFailed).toBe(false);
    expect(chat.engineRef.current).toBe('v2');
  });

  it('keeps a question still waiting for its answer among the messages it read', async () => {
    mocks.stream.mockImplementation(() => new Promise<AssistantTurnResult>(() => {}));
    mount({ requestKey: key() });
    const asked = question();
    ask(asked);
    mocks.load.mockResolvedValueOnce({ available: true, conversation: { id: 'conversation-1', title: '', truncated: false, messages: [{ id: 'm1', role: 'assistant', content: 'Olá!', createdAt: 1 }] } });
    let loaded: unknown = null;
    await act(async () => { loaded = await chat.load(); });
    expect(loaded).toEqual({ engine: 'v2', messages: [{ id: 'm1', role: 'assistant', content: 'Olá!' }, asked] });
  });

  it('on a reset, cancels the answer on its way, deletes the server’s copy, and the next question waits for that', async () => {
    mocks.stream.mockImplementationOnce((options) => new Promise<AssistantTurnResult>((_resolve, reject) => {
      options.onStart?.({ conversationId: 'conversation-old', userMessageId: options.clientMessageId, assistantMessageId: 'answer-old' });
      options.signal?.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true });
    }));
    const deletion = deferred<void>();
    mocks.remove.mockImplementation(() => deletion.promise);
    mount({ requestKey: key() });
    ask(question('antes do reset'));
    await settle();

    act(() => { void chat.resetConversation(); });
    await settle();
    expect(mocks.remove).toHaveBeenCalledWith('conversation-old');
    expect(chat.sending).toBe(false);
    expect(chat.failure).toBeNull();

    mocks.stream.mockImplementation(answers('Conversa nova.'));
    const fresh = question('depois do reset');
    act(() => { chat.send({ question: fresh, conversation: [fresh] }); });
    await settle();
    expect(mocks.stream).toHaveBeenCalledTimes(1);

    deletion.resolve();
    await settle();
    expect(mocks.stream).toHaveBeenCalledTimes(2);
    expect(shown).toEqual([fresh, { id: 'answer-1', role: 'assistant', content: 'Conversa nova.' }]);
  });
});
