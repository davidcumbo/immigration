import { describe, expect, it } from 'vitest';
import { normalizeEventGroupChat, normalizeEventMyChats } from './eventGroupChat';

describe('eventGroupChat', () => {
  it('accepts a Worker ensure payload', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const topic = '22222222-2222-4222-8222-222222222222';
    expect(normalizeEventGroupChat({
      group_id: id,
      topic_id: topic,
      event_id: id,
      name: 'Café',
      path: `/chat-group/${id}?topic=${topic}`,
    })?.path).toBe(`/chat-group/${id}?topic=${topic}`);
  });

  it('lists only well-formed inbox rows', () => {
    expect(normalizeEventMyChats({ items: [{ title: 'x' }] })).toEqual([]);
  });
});
