import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/** On a phone the inbox is the whole screen: no line down either edge (the owner, 2026-10-29). */
describe('the Messages inbox edges', () => {
  const page = readSource('src/pages/MessagesPage.tsx');
  it('draws its side lines only from the md breakpoint up, where they separate the inbox from the chat', () => {
    expect(page).toContain("'h-[calc(100vh-32px)] max-w-[1440px] border-border md:border-x'");
    expect(page).not.toMatch(/['" ]border-x border-border/);
    expect(page).not.toMatch(/['" ]border-r border-border/);
    expect(page.match(/md:border-r/g)).toHaveLength(2);
  });
});
