import { describe, expect, it } from 'vitest';
import {
  GROUP_MESSAGE_PAGE_SIZE,
  GROUP_TOPIC_OPEN_BURSTS,
  GROUP_TOPIC_OPEN_FIRST,
  groupTopicOpenSchedule,
} from './groupTopicMessagePages';
import { readSource } from '../test/readSource';

describe('group topic open schedule', () => {
  it('opens on the newest 3, then four auto bursts of 2, then scroll pages of 8', () => {
    expect(GROUP_TOPIC_OPEN_FIRST).toBe(3);
    expect([...GROUP_TOPIC_OPEN_BURSTS]).toEqual([2, 2, 2, 2]);
    expect(GROUP_MESSAGE_PAGE_SIZE).toBe(8);
    expect(groupTopicOpenSchedule()).toEqual([3, 2, 2, 2, 2]);
  });

  it('the group chat page uses the schedule instead of a flat 30-row open', () => {
    const page = readSource('src/pages/ChatGroupPage.tsx');
    expect(page).toContain('GROUP_TOPIC_OPEN_FIRST');
    expect(page).toContain('GROUP_TOPIC_OPEN_BURSTS');
    expect(page).toContain('GROUP_MESSAGE_PAGE_SIZE');
    expect(page).not.toMatch(/const GROUP_MESSAGE_PAGE_SIZE = 30/);
  });
});
