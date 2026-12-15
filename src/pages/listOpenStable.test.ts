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
      /observer\.observe\(node\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[hasMoreMessages, selectedConv\?\.id\]/,
    );
  });

  it('Notifications does not rebind older-page observer on notifications.length or loading', () => {
    const page = readSource('src/pages/NotificationsPage.tsx');
    expect(page).not.toMatch(
      /IntersectionObserver\([\s\S]*?fetchOlderRef[\s\S]*?\}, \[filter, hasMore, loading, olderFailed, notifications\.length\]/,
    );
    expect(page).toMatch(
      /observer\.observe\(node\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[filter, hasMore, olderFailed\]/,
    );
  });

  it('CommentSection does not rebind page observer on comments.length or loading', () => {
    const page = readSource('src/components/CommentSection.tsx');
    expect(page).toContain('loadingHeadRef');
    expect(page).not.toMatch(
      /IntersectionObserver\([\s\S]*?loadPage\(requestId, 'more'\)[\s\S]*?\}, \[comments\.length, hasMore, loading, loadingMore, loadPage\]/,
    );
    expect(page).toMatch(
      /observer\.observe\(sentinel\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[hasMore, postId\]/,
    );
    expect(page).not.toMatch(
      /\}, \[hasMore, loading\]/,
    );
    expect(page).not.toMatch(
      /\}, \[hasMore, loading, loadingMore, loadPage\]/,
    );
    // Sentinel stays mounted during skeleton so [hasMore, postId] can observe on first paint.
    expect(page).toContain('data-comment-sentinel');
    const listBlock = page.slice(page.indexOf('ref={listRef}'), page.indexOf('shrink-0 border-t border-border'));
    expect(listBlock).toContain('data-comment-sentinel');
    expect(listBlock.indexOf('data-comment-sentinel')).toBeGreaterThan(listBlock.indexOf('CommentSkeleton'));
  });

  it('Messages inbox does not rebind on conversations.length or loading', () => {
    const page = readSource('src/pages/MessagesPage.tsx');
    expect(page).not.toMatch(
      /inboxLoaderRef[\s\S]*?\}, \[hasMoreInbox, loading, conversations\.length\]/,
    );
    expect(page).toMatch(
      /observer\.observe\(node\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[hasMoreInbox\]/,
    );
  });

  it('SavedItemsGrid does not rebind on views.length', () => {
    const page = readSource('src/components/saved/SavedItemsGrid.tsx');
    expect(page).not.toMatch(/\}, \[hasMore, views\.length\]/);
    expect(page).toMatch(
      /observer\.observe\(node\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[hasMore\]/,
    );
  });

  it('CompanionsListSheet does not rebind on rows.length or fetch flips', () => {
    const page = readSource('src/components/CompanionsListSheet.tsx');
    expect(page).toContain('fetchNextPageRef');
    expect(page).not.toMatch(/\}, \[open, hasNextPage, isFetchingNextPage, fetchNextPage, rows\.length\]/);
    expect(page).toMatch(
      /observer\.observe\(sentinel\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[open, hasNextPage\]/,
    );
  });
});
