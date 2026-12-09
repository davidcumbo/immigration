import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Opening a DM always lands on the newest bubble (owner, 2026-12-09).
 * Restoring a saved mid-thread scrollTop + suppressAutoScroll left the reader
 * above the last message; that path must stay gone.
 */
describe('Messages opens at the newest message', () => {
  const page = readSource('src/pages/MessagesPage.tsx');

  it('does not restore a saved scroll offset when a conversation opens', () => {
    expect(page).not.toMatch(/['"`]scroll:['"`]\s*\+\s*selectedConv\.id/);
    expect(page).not.toContain("field, Math.max(0, Math.round(node.scrollTop))");
    expect(page).not.toMatch(/node\.scrollTop\s*=\s*saved/);
  });

  it('pins the message column to the bottom on open, then only while near the end', () => {
    expect(page).toContain('pinNewestOnOpenRef');
    expect(page).toContain('pinNewestOnOpenRef.current = true');
    expect(page).toContain('node.scrollTop = node.scrollHeight');
    expect(page).toContain('scrollHeight - node.scrollTop - node.clientHeight > slack');
    // Prefixed history still suppresses one auto-scroll run.
    expect(page).toContain('suppressAutoScrollRef.current = true');
  });
});
