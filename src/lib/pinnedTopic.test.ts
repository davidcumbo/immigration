import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { livePinnedTopic, topicIdFromSearch } from './pinnedTopic';

const TOPIC = '11111111-1111-4111-8111-111111111111';
const GROUP = '22222222-2222-4222-8222-222222222222';

describe('topicIdFromSearch', () => {
  it('accepts one topic id and refuses Geral or anything else', () => {
    expect(topicIdFromSearch(TOPIC)).toBe(TOPIC);
    expect(topicIdFromSearch('general')).toBeNull();
    expect(topicIdFromSearch('')).toBeNull();
    expect(topicIdFromSearch(null)).toBeNull();
    expect(topicIdFromSearch('not-a-uuid')).toBeNull();
  });
});

describe('livePinnedTopic', () => {
  const card = {
    id: TOPIC,
    name: 'Vistos',
    color: '#1d9bf0',
    group_id: GROUP,
    group_name: 'Lisboa',
    expires_at: '2099-01-01T00:00:00.000Z',
  };

  it('returns the card a profile already carries', () => {
    expect(livePinnedTopic(card)).toEqual(card);
  });

  it('accepts the group chat, which has no topic of its own', () => {
    expect(livePinnedTopic({ ...card, id: GROUP, general: true })).toMatchObject({
      id: GROUP,
      general: true,
      group_id: GROUP,
    });
  });

  it('hides a card that has expired and refuses a card without a topic', () => {
    expect(livePinnedTopic({ ...card, expires_at: '2000-01-01T00:00:00.000Z' })).toBeNull();
    expect(livePinnedTopic(null)).toBeNull();
    expect(livePinnedTopic({ ...card, id: 'general' })).toBeNull();
    expect(livePinnedTopic({ ...card, name: '  ' })).toBeNull();
  });
});

describe('pin wiring', () => {
  const chat = readFileSync('src/pages/ChatGroupPage.tsx', 'utf8');
  const profile = readFileSync('src/pages/ProfilePage.tsx', 'utf8');

  it('creates a topic without listing the ones the group already has', () => {
    expect(chat).not.toContain('allTopics.map');
  });

  it('keeps the account quality column when the profile view gains the pin', () => {
    const migration = readFileSync('supabase/migrations/20261117163000_profile_pinned_topic.sql', 'utf8');
    expect(migration).toContain('case when g.full_record then p.content_quality end as content_quality');
    expect(migration).toContain('p.pinned_topic');
  });

  it('opens a pinned topic straight from the address, and the profile links there', () => {
    expect(chat).toContain('topicIdFromSearch');
    expect(profile).toContain('?topic=');
    expect(profile).toContain('livePinnedTopic');
    expect(chat).toContain('pinned_topic_id');
  });
});
