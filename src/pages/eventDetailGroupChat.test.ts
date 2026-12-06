import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

const PAGE = readSource('src/pages/EventDetailPage.tsx');
const MESSAGES = readSource('src/pages/MessagesPage.tsx');
const CHAT = readSource('src/pages/ChatGroupPage.tsx');
const GROUPS = readSource('src/lib/memberGroups.ts');
const WORKER = readSource('worker/index.ts');
const SHELL = readSource('supabase/migrations/20261206020000_event_chat_hidden_shell.sql');

describe('event meetup group chat (hidden CHAT DE EVENTO shell)', () => {
  it('puts share in the PageHeader, not beside the title', () => {
    expect(PAGE).toContain('right={shareControl}');
    expect(PAGE).toContain("aria-label={t('share')}");
    expect(PAGE).not.toContain('ev-detail-share');
  });

  it('opens Group Chat through the Worker ensure path with eventChat state', () => {
    expect(PAGE).toContain("from '../lib/eventGroupChat'");
    expect(PAGE).toContain('fetchEventGroupChat');
    expect(PAGE).toContain('evGroupChat');
    expect(PAGE).toContain('eventChat: true');
    expect(PAGE).not.toContain('createEventChat');
  });

  it('lists only participating meetup themes in the Messages inbox', () => {
    expect(MESSAGES).toContain('fetchEventMyChats');
    expect(MESSAGES).toContain('evInboxMeetups');
    expect(MESSAGES).toContain('eventChat: true');
  });

  it('leaves an event topic back to Messages, never the community hub', () => {
    expect(CHAT).toContain('isEventChatShell');
    expect(CHAT).toContain("navigate('/messages', { replace: true })");
    expect(CHAT).toContain('leaveEventChat');
    expect(CHAT).toContain("system_key === 'event_chat'");
  });

  it('hides the CHAT DE EVENTO shell from Meus Grupos', () => {
    expect(GROUPS).toContain('system_key');
    expect(GROUPS).toContain('if (!group?.id || group.system_key) continue');
  });

  it('wires Worker routes for ensure + inbox', () => {
    expect(WORKER).toContain("from './events/groupChat'");
    expect(WORKER).toContain('EVENT_MY_CHATS_ROUTE');
    expect(WORKER).toContain('handleEventGroupChat');
  });

  it('uses one hidden shell group and topics keyed by event_id', () => {
    expect(SHELL).toContain('CHAT DE EVENTO');
    expect(SHELL).toContain("system_key = 'event_chat'");
    expect(SHELL).toContain('group_topics');
    expect(SHELL).toContain('event_id');
    expect(SHELL).toContain('event_chat_shell_id');
    expect(SHELL).toContain('on delete cascade');
    expect(SHELL).toContain('event_topic_participant_ok');
    expect(SHELL).toContain('messages_event_topic_participants');
    expect(SHELL).toContain('community_groups_hide_system_shells');
  });
});
