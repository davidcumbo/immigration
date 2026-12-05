import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

const PAGE = readSource('src/pages/EventDetailPage.tsx');
const MESSAGES = readSource('src/pages/MessagesPage.tsx');
const WORKER = readSource('worker/index.ts');
const MIGRATION = readSource('supabase/migrations/20261206010000_event_group_chat_topics.sql');

describe('event meetup group chat (topics in Messages)', () => {
  it('opens Group Chat through the Worker ensure path, not a new chat stack', () => {
    expect(PAGE).toContain("from '../lib/eventGroupChat'");
    expect(PAGE).toContain('fetchEventGroupChat');
    expect(PAGE).toContain('evGroupChat');
    expect(PAGE).toContain('navigate(chat.path');
    expect(PAGE).not.toContain('createEventChat');
  });

  it('lists only participating meetup themes in the Messages inbox', () => {
    expect(MESSAGES).toContain('fetchEventMyChats');
    expect(MESSAGES).toContain('evInboxMeetups');
    expect(MESSAGES).toContain('navigate(chat.path');
  });

  it('wires Worker routes for ensure + inbox', () => {
    expect(WORKER).toContain("from './events/groupChat'");
    expect(WORKER).toContain('EVENT_MY_CHATS_ROUTE');
    expect(WORKER).toContain('handleEventGroupChat');
    expect(WORKER).toContain('parseEventIdFromPath');
  });

  it('reuses community_groups + group_topics and deletes with the event', () => {
    expect(MIGRATION).toContain('event_ensure_group_chat');
    expect(MIGRATION).toContain('event_my_chats');
    expect(MIGRATION).toContain('on delete cascade');
    expect(MIGRATION).toContain('and g.event_id is null');
  });
});
