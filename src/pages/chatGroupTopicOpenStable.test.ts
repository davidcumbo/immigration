import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Topic chat open must stay steady: one newest window, one pin to the bottom,
 * no cascading prepend thrash (owner, 2026-12-09 — cards trembling).
 */
describe('topic chat opens stably', () => {
  const page = readSource('src/pages/ChatGroupPage.tsx');

  it('loads a single open page and does not auto-prepend bursts', () => {
    expect(page).toContain('groupMessagesQuery(null, GROUP_TOPIC_OPEN_FIRST)');
    expect(page).not.toContain('runTopicOpenBursts');
    expect(page).not.toContain('GROUP_TOPIC_OPEN_BURSTS');
  });

  it('clears the previous topic before painting the newest window', () => {
    expect(page).toContain('setMessages([])');
    expect(page).toMatch(/setMessages\(\[\]\);[\s\S]*void fetchMessages\(\)/);
  });

  it('pins to the newest message without a perpetual cover rAF loop', () => {
    expect(page).toContain('node.scrollTop = node.scrollHeight');
    expect(page).toContain('ResizeObserver');
    expect(page).not.toMatch(/frame = requestAnimationFrame\(apply\)/);
  });

  it('only follows live appends while the reader is near the end', () => {
    expect(page).toContain('scrollHeight - node.scrollTop - node.clientHeight > slack');
  });

  it('pins hard once on topic open before the near-bottom gate applies', () => {
    expect(page).toContain('pinNewestOnOpenRef');
    expect(page).toContain('pinNewestOnOpenRef.current = true');
    expect(page).toMatch(/if \(pinNewestOnOpenRef\.current\) \{\s*pinNewestOnOpenRef\.current = false/);
  });
});
