import { describe, expect, it } from 'vitest';
import {
  GROUP_MESSAGE_PAGE_SIZE,
  GROUP_TOPIC_OPEN_BURSTS,
  GROUP_TOPIC_OPEN_FIRST,
  groupTopicOpenSchedule,
} from './groupTopicMessagePages';
import { readSource } from '../test/readSource';

describe('group topic open schedule', () => {
  it('opens one newest window of 8 with no auto-prepend bursts', () => {
    expect(GROUP_TOPIC_OPEN_FIRST).toBe(8);
    expect([...GROUP_TOPIC_OPEN_BURSTS]).toEqual([]);
    expect(GROUP_MESSAGE_PAGE_SIZE).toBe(8);
    expect(groupTopicOpenSchedule()).toEqual([8]);
  });

  it('the group chat page paints once on open and never runs open bursts', () => {
    const page = readSource('src/pages/ChatGroupPage.tsx');
    expect(page).toContain('GROUP_TOPIC_OPEN_FIRST');
    expect(page).toContain('GROUP_MESSAGE_PAGE_SIZE');
    expect(page).not.toContain('GROUP_TOPIC_OPEN_BURSTS');
    expect(page).not.toContain('runTopicOpenBursts');
    expect(page).not.toMatch(/const GROUP_MESSAGE_PAGE_SIZE = 30/);
    // Cover box must not poll every animation frame while the topic is open.
    expect(page).not.toMatch(/frame = requestAnimationFrame\(apply\)/);
    expect(page).toContain('ResizeObserver');
  });
});
