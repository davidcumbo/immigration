import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { AiAssistant, AI_USER_HEADER } from './assistant';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

/**
 * A DurableObjectState backed by a real SQLite database (node:sqlite), so the SQL under test
 * is the SQL that runs in production — only the binding API is emulated.
 */
function sqliteState() {
  let db = new DatabaseSync(':memory:');
  const storage = {
    sql: {
      exec(query: string, ...bindings: unknown[]) {
        const statement = db.prepare(query);
        const rows = statement.columns().length > 0
          ? statement.all(...(bindings as never[]))
          : (statement.run(...(bindings as never[])), []);
        return { toArray: () => rows };
      },
    },
    transactionSync<T>(closure: () => T): T {
      db.exec('BEGIN');
      try {
        const result = closure();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    async deleteAll() {
      db.close();
      db = new DatabaseSync(':memory:');
    },
  };
  return { storage } as unknown as DurableObjectState;
}

function setup() {
  let clock = 1_700_000_000_000;
  const assistant = new AiAssistant(sqliteState(), undefined, () => clock);
  const call = (path: string, { user = OWNER as string | null, method = 'GET' } = {}) =>
    assistant.fetch(new Request(`https://ai-assistant${path}`, {
      method,
      headers: user === null ? {} : { [AI_USER_HEADER]: user },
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
    expect(exported.schemaVersion).toBe(1);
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
