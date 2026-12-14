import { describe, expect, it } from 'vitest';
import { AiAssistant, AI_USER_HEADER, TOOL_NOTES_MAX_CHARS } from './assistant';
import { sqliteState } from './testSupport';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

function setup() {
  let clock = 1_700_000_000_000;
  const assistant = new AiAssistant(sqliteState(), undefined, () => clock);
  const call = (
    path: string,
    { user = OWNER as string | null, method = 'GET', body }: { user?: string | null; method?: string; body?: unknown } = {},
  ) =>
    assistant.fetch(new Request(`https://ai-assistant${path}`, {
      method,
      headers: {
        ...(user === null ? {} : { [AI_USER_HEADER]: user }),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
  return {
    assistant,
    call,
    tick: (ms = 1_000) => { clock += ms; },
  };
}

describe('AiAssistant — owner pinning (a user only ever reaches their own object)', () => {
  it('refuses a request without a verified user id', async () => {
    const { call } = setup();
    expect((await call('/conversations', { user: null })).status).toBe(403);
    expect((await call('/conversations', { user: 'not-a-uuid' })).status).toBe(403);
  });

  it('pins the first user as owner and refuses anyone else, without revealing data', async () => {
    const { assistant, call } = setup();
    expect((await call('/conversations')).status).toBe(200);
    assistant.appendMessage(assistant.createConversation().id, { role: 'user', content: 'private question' });

    const foreign = await call('/conversations', { user: OTHER });
    expect(foreign.status).toBe(403);
    expect(await foreign.text()).not.toContain('private question');
  });
});

describe('AiAssistant — conversations', () => {
  it('starts empty', async () => {
    const { call } = setup();
    expect(await (await call('/conversations')).json()).toEqual({ conversations: [], nextBefore: null });
  });

  it('stores messages, titles a conversation from its first user message, lists newest first', async () => {
    const { assistant, call, tick } = setup();
    const first = assistant.createConversation();
    assistant.appendMessage(first.id, { role: 'user', content: 'Preciso de visto para Portugal?' });
    tick();
    const second = assistant.createConversation();
    assistant.appendMessage(second.id, { role: 'user', content: 'Como renovo o passaporte?' });
    tick();
    assistant.appendMessage(first.id, { role: 'assistant', content: 'Depende da nacionalidade.', model: 'glm', credits: 1 });

    const listed = await (await call('/conversations')).json() as any;
    expect(listed.conversations.map((c: any) => c.id)).toEqual([first.id, second.id]);
    expect(listed.conversations[0]).toMatchObject({ title: 'Preciso de visto para Portugal?', messageCount: 2, kind: 'general' });
  });

  it('returns a conversation in reading order, and only the newest messages when limited', async () => {
    const { assistant, call, tick } = setup();
    const convo = assistant.createConversation();
    for (let i = 0; i < 5; i += 1) {
      assistant.appendMessage(convo.id, { role: i % 2 === 0 ? 'user' : 'assistant', content: `m${i}` });
      tick();
    }
    const full = await (await call(`/conversation?id=${convo.id}`)).json() as any;
    expect(full.messages.map((m: any) => m.content)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4']);
    expect(full.truncated).toBe(false);

    const recent = await (await call(`/conversation?id=${convo.id}&limit=2`)).json() as any;
    expect(recent.messages.map((m: any) => m.content)).toEqual(['m3', 'm4']);
    expect(recent.truncated).toBe(true);
  });

  it('answers 404 for an unknown conversation and 400 for a malformed id', async () => {
    const { call } = setup();
    expect((await call(`/conversation?id=${OTHER}`)).status).toBe(404);
    expect((await call('/conversation?id=../../etc')).status).toBe(400);
  });

  it('refuses messages it should not store', () => {
    const { assistant } = setup();
    const convo = assistant.createConversation();
    expect(assistant.appendMessage(OTHER, { role: 'user', content: 'orphan' })).toBeNull();
    expect(assistant.appendMessage(convo.id, { role: 'user', content: '   ' })).toBeNull();
    expect(assistant.appendMessage(convo.id, { role: 'system' as never, content: 'override' })).toBeNull();
    expect(assistant.appendMessage(convo.id, { role: 'user', content: 'ok‮\u0000' })?.content).toBe('ok');
  });

  it('pages through conversations with a cursor', async () => {
    const { assistant, call, tick } = setup();
    for (let i = 0; i < 3; i += 1) {
      assistant.appendMessage(assistant.createConversation().id, { role: 'user', content: `c${i}` });
      tick();
    }
    const page1 = await (await call('/conversations?limit=2')).json() as any;
    expect(page1.conversations).toHaveLength(2);
    expect(page1.nextBefore).not.toBeNull();
    const page2 = await (await call(`/conversations?limit=2&before=${page1.nextBefore}`)).json() as any;
    expect(page2.conversations.map((c: any) => c.title)).toEqual(['c0']);
    expect(page2.nextBefore).toBeNull();
  });
});

describe('AiAssistant — Muse history (archive / new / activate)', () => {
  it('archives the active thread and opens a blank one without deleting history', async () => {
    const { assistant, call } = setup();
    const first = assistant.createConversation('discovery');
    assistant.appendMessage(first.id, { role: 'user', content: 'Quero trabalhar no Canadá' });

    const created = await (await call('/conversation/new', {
      method: 'POST',
      body: { kind: 'discovery', opening: 'Para onde queres ir?' },
    })).json() as any;
    expect(created.kind).toBe('discovery');
    expect(created.archived).toBe(false);
    expect(created.id).not.toBe(first.id);

    const listed = await (await call('/conversations?kind=discovery')).json() as any;
    expect(listed.conversations).toHaveLength(2);
    const archived = listed.conversations.find((c: any) => c.id === first.id);
    expect(archived.archived).toBe(true);
    expect(archived.messageCount).toBe(1);

    const byKind = await (await call('/conversation/by-kind?kind=discovery')).json() as any;
    expect(byKind.conversation.id).toBe(created.id);
  });

  it('activates an older conversation as the latest for by-kind', async () => {
    const { assistant, call } = setup();
    const older = assistant.createConversation('discovery');
    assistant.appendMessage(older.id, { role: 'user', content: 'Casa em Toronto' });
    await call('/conversation/new', { method: 'POST', body: { kind: 'discovery', opening: 'Olá' } });

    const activated = await (await call('/conversation/activate', {
      method: 'POST',
      body: { id: older.id },
    })).json() as any;
    expect(activated.id).toBe(older.id);
    expect(activated.archived).toBe(false);

    const byKind = await (await call('/conversation/by-kind?kind=discovery')).json() as any;
    expect(byKind.conversation.id).toBe(older.id);
    expect(byKind.conversation.messages.some((m: any) => m.content === 'Casa em Toronto')).toBe(true);
  });
});

describe('AiAssistant — deletion and export (the user\'s data rights)', () => {
  it('deletes a conversation with its messages, and only via POST', async () => {
    const { assistant, call } = setup();
    const convo = assistant.createConversation();
    assistant.appendMessage(convo.id, { role: 'user', content: 'delete me' });

    expect((await call(`/conversation/delete?id=${convo.id}`)).status).toBe(405);
    expect(await (await call(`/conversation/delete?id=${convo.id}`, { method: 'POST' })).json()).toEqual({ deleted: true });
    expect((await call(`/conversation?id=${convo.id}`)).status).toBe(404);
    expect(await (await call(`/conversation/delete?id=${convo.id}`, { method: 'POST' })).json()).toEqual({ deleted: false });
  });

  it('exports every conversation with its messages', async () => {
    const { assistant, call } = setup();
    const convo = assistant.createConversation();
    assistant.appendMessage(convo.id, { role: 'user', content: 'pergunta' });
    assistant.appendMessage(convo.id, { role: 'assistant', content: 'resposta' });

    const exported = await (await call('/export')).json() as any;
    expect(exported.schemaVersion).toBe(2);
    expect(exported.conversations).toHaveLength(1);
    expect(exported.conversations[0].messages.map((m: any) => m.content)).toEqual(['pergunta', 'resposta']);
  });

  it('erases everything, only via POST, and starts empty afterwards', async () => {
    const { assistant, call } = setup();
    assistant.appendMessage(assistant.createConversation().id, { role: 'user', content: 'gone soon' });

    expect((await call('/erase')).status).toBe(405);
    expect(await (await call('/erase', { method: 'POST' })).json()).toEqual({ erased: true });
    expect(await (await call('/conversations')).json()).toEqual({ conversations: [], nextBefore: null });
    expect(await (await call('/export')).text()).not.toContain('gone soon');
  });
});

describe('AiAssistant — one turn at a time per user', () => {
  it('refuses a second concurrent turn and lets an abandoned lock be taken over after its TTL', () => {
    const { assistant, tick } = setup();
    expect(assistant.acquireTurn('turn-a', 10_000)).toEqual({ acquired: true });

    const blocked = assistant.acquireTurn('turn-b', 10_000);
    expect(blocked.acquired).toBe(false);
    if (!blocked.acquired) expect(blocked.retryAfterMs).toBe(10_000);

    expect(assistant.acquireTurn('turn-a', 10_000)).toEqual({ acquired: true });
    tick(10_001);
    expect(assistant.acquireTurn('turn-b', 10_000)).toEqual({ acquired: true });
  });

  it('only the holder can release the lock', () => {
    const { assistant } = setup();
    assistant.acquireTurn('turn-a');
    expect(assistant.releaseTurn('turn-b')).toBe(false);
    expect(assistant.releaseTurn('turn-a')).toBe(true);
    expect(assistant.acquireTurn('turn-b')).toEqual({ acquired: true });
  });

  it('caps a lock at the maximum TTL whatever the caller asks for', () => {
    const { assistant } = setup();
    assistant.acquireTurn('turn-a', 24 * 60 * 60_000);
    const blocked = assistant.acquireTurn('turn-b');
    expect(blocked.acquired).toBe(false);
    if (!blocked.acquired) expect(blocked.retryAfterMs).toBeLessThanOrEqual(5 * 60_000);
  });
});

it('answers 404 for an unknown internal operation', async () => {
  const { call } = setup();
  expect((await call('/drop-table')).status).toBe(404);
});

const TURN_A = '33333333-3333-4333-8333-333333333333';
const TURN_B = '44444444-4444-4444-8444-444444444444';
const MSG_USER = '55555555-5555-4555-8555-555555555555';
const MSG_ASSISTANT = '66666666-6666-4666-8666-666666666666';

function setupWithPost() {
  const base = setup();
  const post = (path: string, body: unknown) =>
    base.assistant.fetch(new Request(`https://ai-assistant${path}`, {
      method: 'POST',
      headers: { [AI_USER_HEADER]: OWNER, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }));
  return { ...base, post };
}

describe('AiAssistant — journey conversations and the one-time legacy import', () => {
  it('asks for the import before showing a kind that has pre-v2 history, and not otherwise', async () => {
    const { call } = setupWithPost();
    expect(await (await call('/conversation/by-kind?kind=discovery&legacy=1')).json()).toEqual({ status: 'needs_import' });
    expect(await (await call('/conversation/by-kind?kind=discovery')).json()).toEqual({ status: 'ok', conversation: null });
    expect((await call('/conversation/by-kind?kind=../x')).status).toBe(400);
  });

  it('imports once, in order, keeping the original timestamps, and titles from the first user message', async () => {
    const { post, call } = setupWithPost();
    // Before the test clock (2023-11-14): a timestamp from the future is clamped to "now".
    const messages = [
      { role: 'assistant', content: 'Olá! Eu sou o Panfilo.ai', createdAt: '2023-11-01T10:00:00.000Z' },
      { role: 'user', content: 'Quero trabalhar fora', createdAt: '2023-11-01T10:01:00.000Z' },
      { role: 'system', content: 'ignored: not a chat role', createdAt: '2023-11-01T10:01:30.000Z' },
      { role: 'assistant', content: 'Percebes como funciona? [YESNO_CHECK][/YESNO_CHECK]', createdAt: '2023-11-01T10:02:00.000Z' },
    ];
    const imported = await (await post('/conversation/import', { kind: 'discovery', messages })).json() as any;
    expect(imported).toMatchObject({ imported: true, count: 3 });

    const shown = await (await call('/conversation/by-kind?kind=discovery&legacy=1')).json() as any;
    expect(shown.status).toBe('ok');
    expect(shown.conversation.title).toBe('Quero trabalhar fora');
    expect(shown.conversation.messages.map((m: any) => m.content)).toEqual([
      'Olá! Eu sou o Panfilo.ai',
      'Quero trabalhar fora',
      'Percebes como funciona? [YESNO_CHECK][/YESNO_CHECK]',
    ]);
    expect(shown.conversation.messages[0].createdAt).toBe(Date.parse('2023-11-01T10:00:00.000Z'));

    const again = await (await post('/conversation/import', { kind: 'discovery', messages })).json() as any;
    expect(again).toEqual({ imported: false, conversationId: null, count: 0 });
  });

  it('marks an empty history as imported, and a reset never brings old messages back', async () => {
    const { post, call } = setupWithPost();
    await post('/conversation/import', { kind: 'discovery', messages: [] });
    expect(await (await call('/conversation/by-kind?kind=discovery&legacy=1')).json()).toEqual({ status: 'ok', conversation: null });

    const { post: post2, call: call2 } = setupWithPost();
    const res = await (await post2('/conversation/import', { kind: 'discovery', messages: [{ role: 'user', content: 'old' }] })).json() as any;
    await call2(`/conversation/delete?id=${res.conversationId}`, { method: 'POST' });
    expect(await (await call2('/conversation/by-kind?kind=discovery&legacy=1')).json()).toEqual({ status: 'ok', conversation: null });
    await post2('/conversation/import', { kind: 'discovery', messages: [{ role: 'user', content: 'old' }] });
    expect(await (await call2('/conversation/by-kind?kind=discovery&legacy=1')).json()).toEqual({ status: 'ok', conversation: null });
  });

  it('never imports again after an erase that names the kind', async () => {
    const { post, call } = setupWithPost();
    await post('/conversation/import', { kind: 'discovery', messages: [{ role: 'user', content: 'antes' }] });
    expect(await (await call('/erase?legacy=discovery', { method: 'POST' })).json()).toEqual({ erased: true });
    expect(await (await call('/conversation/by-kind?kind=discovery&legacy=1')).json()).toEqual({ status: 'ok', conversation: null });
    expect(await (await call('/export')).text()).not.toContain('antes');
  });
});

describe('AiAssistant — turns (begin → finish | abort)', () => {
  const begin = (post: (p: string, b: unknown) => Promise<Response>, turnId = TURN_A, extra: Record<string, unknown> = {}) =>
    post('/turn/begin', { kind: 'discovery', turnId, opening: 'Olá! Conta-me tudo.', historyLimit: 200, ...extra });

  it('waits for the legacy import before starting a turn', async () => {
    const { post } = setupWithPost();
    expect(await (await begin(post, TURN_A, { legacy: true })).json()).toEqual({ status: 'needs_import' });
    // No lock was taken: another turn can start once the import is done.
    await post('/conversation/import', { kind: 'discovery', messages: [] });
    expect((await (await begin(post, TURN_B, { legacy: true })).json() as any).status).toBe('ok');
  });

  it('creates the conversation with the opening, and refuses a second turn while one runs', async () => {
    const { post } = setupWithPost();
    const first = await (await begin(post)).json() as any;
    expect(first).toMatchObject({ status: 'ok', created: true });
    expect(first.history).toEqual([{ role: 'assistant', content: 'Olá! Conta-me tudo.' }]);

    const blocked = await begin(post, TURN_B);
    expect(blocked.status).toBe(409);
    expect((await blocked.json() as any).status).toBe('busy');
  });

  it('stores the question and the answer together, then frees the lock; a retried finish is harmless', async () => {
    const { post, call } = setupWithPost();
    const started = await (await begin(post)).json() as any;
    const finish = {
      turnId: TURN_A,
      conversationId: started.conversationId,
      user: { id: MSG_USER, content: 'Quero estudar em Portugal' },
      assistant: { id: MSG_ASSISTANT, content: 'Ótimo! Que curso?', model: '@cf/zai-org/glm-4.7-flash', promptVersion: 'discovery@1', inputTokens: 900, outputTokens: 40, credits: 99 },
    };
    expect(await (await post('/turn/finish', finish)).json()).toEqual({ stored: true });
    expect(await (await post('/turn/finish', finish)).json()).toEqual({ stored: true, duplicate: true });

    const shown = await (await call('/conversation/by-kind?kind=discovery')).json() as any;
    expect(shown.conversation.messages.map((m: any) => [m.id, m.role, m.content])).toEqual([
      [expect.any(String), 'assistant', 'Olá! Conta-me tudo.'],
      [MSG_USER, 'user', 'Quero estudar em Portugal'],
      [MSG_ASSISTANT, 'assistant', 'Ótimo! Que curso?'],
    ]);
    expect(shown.conversation.title).toBe('Quero estudar em Portugal');

    // The lock is free, and the next turn reads the whole exchange back.
    const next = await (await begin(post, TURN_B)).json() as any;
    expect(next.created).toBe(false);
    expect(next.history.map((m: any) => m.content)).toEqual(['Olá! Conta-me tudo.', 'Quero estudar em Portugal', 'Ótimo! Que curso?']);
  });

  it('stores confirmation cards with the answer so the browser can redraw them after a reload', async () => {
    const { post, call } = setupWithPost();
    const started = await (await begin(post)).json() as any;
    const proposals = [{
      tool: 'save_campaign_draft',
      summary: 'Save the campaign as a draft',
      args: { name: 'Viva' },
      token: '1800000000000.camp',
      expiresAt: 1_800_000_000_000,
      target: 'campaign:new',
    }];
    await post('/turn/finish', {
      turnId: TURN_A,
      conversationId: started.conversationId,
      user: { id: MSG_USER, content: 'Guarda a campanha' },
      assistant: { id: MSG_ASSISTANT, content: 'Há um cartão à espera.', proposals },
    });
    const shown = await (await call('/conversation/by-kind?kind=discovery')).json() as any;
    expect(shown.conversation.messages.find((m: any) => m.id === MSG_ASSISTANT).proposals).toEqual(proposals);
    // A retry of the same question gets the cards again with the stored answer.
    const answered = await (await begin(post, TURN_A, { userMessageId: MSG_USER })).json() as any;
    expect(answered).toMatchObject({ status: 'answered', assistantMessageId: MSG_ASSISTANT, proposals });
  });

  it('keeps an answer\'s tool notes for the turns that follow — never in what the browser reads — and erases them with it', async () => {
    const { post, call } = setupWithPost();
    const started = await (await begin(post)).json() as any;
    const notes = '- get_service_slots: {"service_id":"07e2f3a7","days":[{"date":"2026-10-25","times":["18:00"]}]}';
    await post('/turn/finish', {
      turnId: TURN_A,
      conversationId: started.conversationId,
      user: { id: MSG_USER, content: 'Que horários tem a VFS?' },
      assistant: { id: MSG_ASSISTANT, content: 'Tem às 18:00.', toolNotes: notes },
    });

    // The next turn reads them with the answer they belong to; a user message never carries any.
    const next = await (await begin(post, TURN_B)).json() as any;
    expect(next.history.at(-1)).toEqual({ role: 'assistant', content: 'Tem às 18:00.', toolNotes: notes });
    expect(next.history.find((m: any) => m.role === 'user')).not.toHaveProperty('toolNotes');

    // What the browser reads holds the text only; the member's own data export holds the notes too.
    const shown = await (await call('/conversation/by-kind?kind=discovery')).text();
    expect(shown).not.toContain('07e2f3a7');
    expect(shown).not.toContain('toolNotes');
    const exported = await (await call('/export')).json() as any;
    expect(exported.conversations[0].messages.find((m: any) => m.id === MSG_ASSISTANT).toolNotes).toBe(notes);

    // Erasing the data erases them too.
    await post('/turn/abort', { turnId: TURN_B });
    await post('/erase', {});
    const after = await (await begin(post, TURN_A)).json() as any;
    expect(JSON.stringify(after)).not.toContain('07e2f3a7');
  });

  it('hands the newest two answers\' notes whole, and of older answers only the lines naming a change they proposed', async () => {
    const { post } = setupWithPost();
    const id = (n: number, kind: number) => `${String(n).repeat(8)}-${String(kind).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(kind).repeat(12)}`;
    const proposal = '- validate_document (proposta nessa resposta, documento 00000000-0000-4000-8000-0000000000d1; pode já ter sido confirmada, recusada ou ter expirado): "Validar o documento \\"Passaporte\\""';
    const notes = [`- get_document_checklist: {"total":1}\n${proposal}`, '- search_mentors: {"matches":[]}', '- get_service_slots: {"days":[]}'];
    for (const [index, toolNotes] of notes.entries()) {
      const turnId = id(index + 1, 1);
      const started = await (await begin(post, turnId)).json() as any;
      await post('/turn/finish', { turnId, conversationId: started.conversationId, user: { id: id(index + 1, 2), content: `Pergunta ${index}` }, assistant: { id: id(index + 1, 3), content: `Resposta ${index}`, toolNotes } });
    }
    const next = await (await begin(post, id(7, 1))).json() as any;
    const answers = next.history.filter((m: any) => m.role === 'assistant' && m.content.startsWith('Resposta'));
    // The oldest keeps only its proposal (a dismissed validation is not proposed again); the newest two whole.
    expect(answers.map((m: any) => m.toolNotes)).toEqual([proposal, notes[1], notes[2]]);
  });

  it('bounds the notes it keeps, and keeps none for a user message', async () => {
    const { post } = setupWithPost();
    const started = await (await begin(post)).json() as any;
    await post('/turn/finish', {
      turnId: TURN_A,
      conversationId: started.conversationId,
      user: { id: MSG_USER, content: 'Olá', toolNotes: 'should never be kept' },
      assistant: { id: MSG_ASSISTANT, content: 'Olá!', toolNotes: 'x'.repeat(10_000) },
    });
    const next = await (await begin(post, TURN_B)).json() as any;
    expect(next.history.at(-1).toolNotes).toHaveLength(TOOL_NOTES_MAX_CHARS);
    expect(JSON.stringify(next.history)).not.toContain('should never be kept');
  });

  it('an object created before tool notes existed gains the column on its next request and keeps every message', async () => {
    const state = sqliteState();
    // The schema as it was: messages with no tool_notes column, one conversation already in it.
    state.storage.sql.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    state.storage.sql.exec(`INSERT INTO meta (key, value) VALUES ('owner', ?)`, OWNER);
    state.storage.sql.exec(`CREATE TABLE conversations (id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'general', title TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, archived INTEGER NOT NULL DEFAULT 0)`);
    state.storage.sql.exec(`CREATE TABLE messages (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, role TEXT NOT NULL CHECK (role IN ('user', 'assistant')), content TEXT NOT NULL, attachments_json TEXT, model TEXT, prompt_version TEXT, input_tokens INTEGER, output_tokens INTEGER, credits INTEGER, reservation_id TEXT, created_at INTEGER NOT NULL)`);
    const conversationId = '77777777-7777-4777-8777-777777777777';
    state.storage.sql.exec(`INSERT INTO conversations (id, kind, title, created_at, updated_at) VALUES (?, 'discovery', 'antiga', 1, 1)`, conversationId);
    state.storage.sql.exec(`INSERT INTO messages (id, conversation_id, role, content, created_at) VALUES ('88888888-8888-4888-8888-888888888888', ?, 'assistant', 'Mensagem antiga', 1)`, conversationId);

    const assistant = new AiAssistant(state);
    const post = (path: string, body: unknown) => assistant.fetch(new Request(`https://ai-assistant${path}`, {
      method: 'POST', headers: { [AI_USER_HEADER]: OWNER, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }));
    const started = await (await post('/turn/begin', { kind: 'discovery', turnId: TURN_A, historyLimit: 200 })).json() as any;
    expect(started.history).toEqual([{ role: 'assistant', content: 'Mensagem antiga' }]);
    expect(await (await post('/turn/finish', {
      turnId: TURN_A, conversationId, user: { id: MSG_USER, content: 'E agora?' }, assistant: { id: MSG_ASSISTANT, content: 'Agora sim.', toolNotes: '- search_mentors: {"matches":[]}' },
    })).json()).toEqual({ stored: true });
    const next = await (await post('/turn/begin', { kind: 'discovery', turnId: TURN_B, historyLimit: 200 })).json() as any;
    expect(next.history.map((m: any) => m.content)).toEqual(['Mensagem antiga', 'E agora?', 'Agora sim.']);
    expect(next.history.at(-1).toolNotes).toBe('- search_mentors: {"matches":[]}');
  });

  it('stores nothing when the chat was reset during the answer, and still frees the lock', async () => {
    const { post, call } = setupWithPost();
    const started = await (await begin(post)).json() as any;
    await call(`/conversation/delete?id=${started.conversationId}`, { method: 'POST' });
    const finished = await (await post('/turn/finish', {
      turnId: TURN_A,
      conversationId: started.conversationId,
      user: { id: MSG_USER, content: 'pergunta' },
      assistant: { id: MSG_ASSISTANT, content: 'resposta' },
    })).json();
    expect(finished).toEqual({ stored: false });
    expect((await (await begin(post, TURN_B)).json() as any)).toMatchObject({ status: 'ok', created: true });
  });

  it('abort frees the lock without writing anything', async () => {
    const { post, call } = setupWithPost();
    await begin(post);
    expect(await (await post('/turn/abort', { turnId: TURN_A })).json()).toEqual({ released: true });
    const shown = await (await call('/conversation/by-kind?kind=discovery')).json() as any;
    expect(shown.conversation.messages).toHaveLength(1);
    expect((await (await begin(post, TURN_B)).json() as any).status).toBe('ok');
  });

  it('reads back up to 200 messages, plus the opening a long conversation pushed out of them', async () => {
    const chat = (length: number) => Array.from({ length }, (_, i) => ({ role: i % 2 === 0 ? 'assistant' : 'user', content: `m${i}` }));
    const contents = (list: any[]) => list.map((m) => m.content);

    // 230 messages: the newest 200, and the first 20 (the cap, whatever is asked for).
    const long = setupWithPost();
    await long.post('/conversation/import', { kind: 'discovery', messages: chat(230) });
    const started = await (await begin(long.post, TURN_A, { headLimit: 500 })).json() as any;
    expect(started.history).toHaveLength(200);
    expect(started.history[0].content).toBe('m30');
    expect(contents(started.head)).toEqual(contents(chat(20)));

    // 205 messages: only the 5 the window misses — the head never repeats a message of it.
    const edge = setupWithPost();
    await edge.post('/conversation/import', { kind: 'discovery', messages: chat(205) });
    const edgeStart = await (await begin(edge.post, TURN_A, { headLimit: 20 })).json() as any;
    expect(contents(edgeStart.head)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4']);
    expect(edgeStart.history[0].content).toBe('m5');

    // Nothing extra when it was not asked for, or when the whole conversation fits.
    await edge.post('/turn/abort', { turnId: TURN_A });
    expect((await (await begin(edge.post, TURN_B)).json() as any).head).toEqual([]);
    const short = setupWithPost();
    await short.post('/conversation/import', { kind: 'discovery', messages: chat(12) });
    expect((await (await begin(short.post, TURN_A, { headLimit: 20 })).json() as any).head).toEqual([]);
  });

  it('only accepts its turn operations as POST with a valid body', async () => {
    const { call, post } = setupWithPost();
    expect((await call('/turn/begin')).status).toBe(405);
    expect((await call('/turn/renew')).status).toBe(405);
    expect((await call('/turn/reserved')).status).toBe(405);
    expect((await post('/turn/begin', { kind: 'discovery', turnId: 'not-a-uuid' })).status).toBe(400);
    expect((await post('/turn/renew', { turnId: 'not-a-uuid' })).status).toBe(400);
    expect((await post('/turn/reserved', { turnId: TURN_A, reservationId: 'nope' })).status).toBe(400);
    expect((await post('/turn/finish', { turnId: TURN_A })).status).toBe(400);
    expect((await post('/conversation/import', { kind: 'discovery', messages: 'nope' })).status).toBe(400);
  });

  it('keeps a running turn’s lock while it is renewed, and a dead turn’s lock lapses within its TTL', async () => {
    const { post, tick } = setupWithPost();
    await begin(post, TURN_A, { ttlMs: 30_000 });
    for (let i = 0; i < 6; i += 1) {
      tick(10_000);
      expect(await (await post('/turn/renew', { turnId: TURN_A, ttlMs: 30_000 })).json()).toEqual({ renewed: true });
    }
    // A minute later the renewed lock still holds.
    expect((await begin(post, TURN_B)).status).toBe(409);
    // No renewal for longer than the TTL: the turn's Worker died, and the lock lapses.
    tick(31_000);
    expect((await (await begin(post, TURN_B)).json() as any).status).toBe('ok');
  });

  it('never lets a late renewal take a lock back: not after its turn ended, not from the turn that took over', async () => {
    const { post, tick } = setupWithPost();
    await begin(post, TURN_A, { ttlMs: 30_000 });
    await post('/turn/abort', { turnId: TURN_A });
    expect(await (await post('/turn/renew', { turnId: TURN_A, ttlMs: 30_000 })).json()).toEqual({ renewed: false });
    expect((await (await begin(post, TURN_B)).json() as any).status).toBe('ok');
    tick(1_000);
    expect(await (await post('/turn/renew', { turnId: TURN_A, ttlMs: 30_000 })).json()).toEqual({ renewed: false });
    expect((await begin(post, TURN_A)).status).toBe(409);
  });

  it('answers a question it already stored with that answer, without taking the lock', async () => {
    const { post } = setupWithPost();
    const started = await (await begin(post, TURN_A, { userMessageId: MSG_USER })).json() as any;
    expect(started.status).toBe('ok');
    await post('/turn/finish', {
      turnId: TURN_A,
      conversationId: started.conversationId,
      user: { id: MSG_USER, content: 'Quero estudar em Portugal' },
      assistant: { id: MSG_ASSISTANT, content: 'Ótimo! Que curso?' },
    });
    expect(await (await begin(post, TURN_B, { userMessageId: MSG_USER })).json()).toEqual({
      status: 'answered', conversationId: started.conversationId, userMessageId: MSG_USER, assistantMessageId: MSG_ASSISTANT, content: 'Ótimo! Que curso?',
    });
    // No lock was taken by the replay: a new question starts at once.
    expect((await (await begin(post, TURN_B)).json() as any).status).toBe('ok');
  });

  it('hands back the credit hold of a turn that died until a later turn records its own — and forgets a hold its turn ended', async () => {
    const HOLD = '77777777-7777-4777-8777-777777777777';
    const OWN = '99999999-9999-4999-8999-999999999999';
    const TURN_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const dead = setupWithPost();
    await begin(dead.post, TURN_A, { ttlMs: 30_000 });
    await dead.post('/turn/reserved', { turnId: TURN_A, reservationId: HOLD });
    // While the turn may still be running, nothing is handed back (the next turn is refused as busy).
    expect((await begin(dead.post, TURN_B)).status).toBe(409);
    dead.tick(31_000);
    expect((await (await begin(dead.post, TURN_B)).json() as any).orphanReservationId).toBe(HOLD);
    // The answer of that begin was lost and it is tried again: the hold is handed again, never lost
    // (releasing a hold already released moves nothing).
    expect((await (await begin(dead.post, TURN_B)).json() as any).orphanReservationId).toBe(HOLD);
    // The turn it was handed to ends (it released it on its way in): the record goes with it, and
    // later turns are not handed it again.
    await dead.post('/turn/abort', { turnId: TURN_B });
    expect((await (await begin(dead.post, TURN_C)).json() as any).orphanReservationId).toBeNull();
    // A turn records its own hold while it holds the lock; one that lost it never overwrites it.
    expect(await (await dead.post('/turn/reserved', { turnId: TURN_C, reservationId: OWN })).json()).toEqual({ recorded: true });
    expect(await (await dead.post('/turn/reserved', { turnId: TURN_A, reservationId: HOLD })).json()).toEqual({ recorded: false });
    await dead.post('/turn/abort', { turnId: TURN_C });
    expect((await (await begin(dead.post, TURN_B)).json() as any).orphanReservationId).toBeNull();

    // A turn that ended normally (finish or abort) leaves nothing to hand back.
    const ended = setupWithPost();
    await begin(ended.post, TURN_A);
    await ended.post('/turn/reserved', { turnId: TURN_A, reservationId: HOLD });
    await ended.post('/turn/abort', { turnId: TURN_A });
    expect((await (await begin(ended.post, TURN_B)).json() as any).orphanReservationId).toBeNull();
  });
});
