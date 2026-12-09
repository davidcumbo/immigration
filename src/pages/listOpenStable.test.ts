import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * List/chat open thrash: IntersectionObservers that rebound on every item count
 * remounted mid-open and chained loads while the sentinel stayed in range
 * (owner, 2026-12-09 — same class as topic-chat card shake).
 */
describe('list surfaces open without length-rebinding observers', () => {
  it('Messages does not rebind older-page observer on messages.length', () => {
    const page = readSource('src/pages/MessagesPage.tsx');
    expect(page).toContain('olderMessagesLoaderRef');
    expect(page).not.toMatch(
      /IntersectionObserver\([\s\S]*?loadOlderMessagesRef[\s\S]*?\}, \[hasMoreMessages, loadingMessages, messages\.length/,
    );
    expect(page).toMatch(
      /observer\.observe\(node\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[hasMoreMessages, loadingMessages, selectedConv\?\.id\]/,
    );
  });

  it('Notifications does not rebind older-page observer on notifications.length', () => {
    const page = readSource('src/pages/NotificationsPage.tsx');
    expect(page).not.toMatch(
      /IntersectionObserver\([\s\S]*?fetchOlderRef[\s\S]*?\}, \[filter, hasMore, loading, olderFailed, notifications\.length\]/,
    );
    expect(page).toMatch(
      /observer\.observe\(node\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[filter, hasMore, loading, olderFailed\]/,
    );
  });

  it('CommentSection does not rebind page observer on comments.length', () => {
    const page = readSource('src/components/CommentSection.tsx');
    expect(page).not.toMatch(
      /IntersectionObserver\([\s\S]*?loadPage\(requestId, 'more'\)[\s\S]*?\}, \[comments\.length, hasMore, loading, loadingMore, loadPage\]/,
    );
    expect(page).toMatch(
      /observer\.observe\(sentinel\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[hasMore, loading, loadingMore, loadPage\]/,
    );
  });
});
