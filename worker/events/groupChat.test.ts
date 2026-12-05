import { describe, expect, it } from 'vitest';
import {
  normalizeEventGroupChat,
  normalizeEventMyChats,
  parseEventIdFromPath,
} from './groupChat';

describe('event group chat worker helpers', () => {
  it('parses /api/events/:id/group-chat', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(parseEventIdFromPath(`/api/events/${id}/group-chat`)).toBe(id);
    expect(parseEventIdFromPath('/api/events/not-a-uuid/group-chat')).toBeNull();
    expect(parseEventIdFromPath('/api/events/my-chats')).toBeNull();
  });

  it('normalizes ensure payload and rejects bad paths', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const topic = '22222222-2222-4222-8222-222222222222';
    expect(normalizeEventGroupChat({
      group_id: id,
      topic_id: topic,
      event_id: id,
      name: 'Café com Rebecca',
      path: `/chat-group/${id}?topic=${topic}`,
    })).toEqual({
      group_id: id,
      topic_id: topic,
      event_id: id,
      name: 'Café com Rebecca',
      path: `/chat-group/${id}?topic=${topic}`,
    });
    expect(normalizeEventGroupChat({
      group_id: id,
      topic_id: topic,
      event_id: id,
      name: 'X',
      path: 'https://evil.example/',
    })).toBeNull();
  });

  it('normalizes inbox chat rows', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const topic = '22222222-2222-4222-8222-222222222222';
    expect(normalizeEventMyChats({
      items: [{
        event_id: id,
        title: 'Meetup',
        group_id: id,
        topic_id: topic,
        path: `/chat-group/${id}?topic=${topic}`,
        last_message: 'Olá',
        last_message_at: '2026-12-05T12:00:00Z',
      }, {
        event_id: 'bad',
        title: 'Nope',
      }],
    })).toEqual([{
      event_id: id,
      title: 'Meetup',
      group_id: id,
      topic_id: topic,
      path: `/chat-group/${id}?topic=${topic}`,
      last_message: 'Olá',
      last_message_at: '2026-12-05T12:00:00Z',
    }]);
  });
});
