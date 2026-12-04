import { describe, expect, it } from 'vitest';
import {
  GROUP_TOPIC_DISCOVERY_GUTTER,
  GROUP_TOPIC_DISCOVERY_SHELL,
  groupTopicChatHref,
  normalizeGroupTopicFeedItems,
} from './groupTopicFeed';

const TOPIC = '22222222-2222-4222-8222-222222222222';
const GROUP = '33333333-3333-4333-8333-333333333333';

describe('groupTopicFeed', () => {
  it('keeps Search and Home theme cards on the same discovery gutter', () => {
    expect(GROUP_TOPIC_DISCOVERY_GUTTER).toMatch(/w-full/);
    expect(GROUP_TOPIC_DISCOVERY_GUTTER).toMatch(/min-w-0/);
    expect(GROUP_TOPIC_DISCOVERY_GUTTER).not.toMatch(/px-1/);
    expect(GROUP_TOPIC_DISCOVERY_SHELL).toContain(GROUP_TOPIC_DISCOVERY_GUTTER);
    expect(GROUP_TOPIC_DISCOVERY_SHELL).toMatch(/flex flex-col gap-3/);
  });

  it('builds the chat deep link', () => {
    expect(groupTopicChatHref({ id: TOPIC, group_id: GROUP })).toBe(
      `/chat-group/${GROUP}?topic=${TOPIC}`,
    );
  });

  it('keeps only live, well-formed topics', () => {
    const items = normalizeGroupTopicFeedItems([
      {
        id: TOPIC,
        name: '  Housing  ',
        color: '#ABCDEF',
        group_id: GROUP,
        group_name: ' Porto ',
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        is_member: true,
      },
      {
        id: 'bad',
        name: 'x',
        color: '#000000',
        group_id: GROUP,
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      },
    ]);
    expect(items).toEqual([{
      id: TOPIC,
      name: 'Housing',
      color: '#abcdef',
      group_id: GROUP,
      group_name: 'Porto',
      group_banner_url: null,
      group_flag: '',
      expires_at: expect.any(String),
      created_at: null,
      is_member: true,
      message_count: 0,
      viral: true,
      participant_avatars: [],
      participant_count: 0,
    }]);
  });

  it('keeps the group banner and flag for the card avatar', () => {
    const items = normalizeGroupTopicFeedItems([{
      id: TOPIC,
      name: 'Housing',
      color: '#1d9bf0',
      group_id: GROUP,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      group_banner_url: '/group-cover.webp',
      group_flag: '🇦🇴',
    }]);
    expect(items[0]?.group_banner_url).toBe('/group-cover.webp');
    expect(items[0]?.group_flag).toBe('🇦🇴');
  });

  it('keeps mutual-companion participant avatars', () => {
    const items = normalizeGroupTopicFeedItems([{
      id: TOPIC,
      name: 'Housing',
      color: '#1d9bf0',
      group_id: GROUP,
      expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      participant_avatars: ['/a.webp', 'javascript:x', 'https://cdn.example/b.webp'],
      participant_count: 5,
    }]);
    expect(items[0]?.participant_avatars).toEqual(['/a.webp', 'https://cdn.example/b.webp']);
    expect(items[0]?.participant_count).toBe(5);
  });
});
