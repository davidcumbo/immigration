import { describe, expect, it } from 'vitest';
import {
  COMMENT_PAGE_SIZE,
  commentFromRow,
  flattenCommentNodes,
  mergeCommentPage,
  nestCommentRows,
  type CommentNode,
} from './commentThread';

function node(partial: Partial<CommentNode> & Pick<CommentNode, 'id' | 'parent_id' | 'created_at'>): CommentNode {
  return {
    post_id: 'p1',
    author_id: 'u1',
    content: partial.content ?? partial.id,
    likes_count: 0,
    dislikes_count: 0,
    isLiked: false,
    isDisliked: false,
    author: { full_name: 'A', avatar_url: '' },
    replies: [],
    ...partial,
  };
}

describe('commentThread', () => {
  it('exposes a modest page size so the sheet never nests the whole thread at once', () => {
    expect(COMMENT_PAGE_SIZE).toBeGreaterThanOrEqual(10);
    expect(COMMENT_PAGE_SIZE).toBeLessThanOrEqual(40);
  });

  it('nests replies under parents and parks orphans at the root until the parent arrives', () => {
    const reply = node({ id: 'r1', parent_id: 'c1', created_at: '2026-01-01T00:01:00Z' });
    const orphanOnly = nestCommentRows([reply]);
    expect(orphanOnly).toHaveLength(1);
    expect(orphanOnly[0].id).toBe('r1');

    const rooted = nestCommentRows([
      node({ id: 'c1', parent_id: null, created_at: '2026-01-01T00:00:00Z' }),
      reply,
    ]);
    expect(rooted).toHaveLength(1);
    expect(rooted[0].id).toBe('c1');
    expect(rooted[0].replies?.map((r) => r.id)).toEqual(['r1']);
  });

  it('orders roots newest-first and keeps the viewer on top', () => {
    const rooted = nestCommentRows(
      [
        node({ id: 'c1', parent_id: null, created_at: '2026-01-01T00:00:00Z', author_id: 'other' }),
        node({ id: 'c2', parent_id: null, created_at: '2026-01-01T00:02:00Z', author_id: 'other' }),
        node({ id: 'mine', parent_id: null, created_at: '2026-01-01T00:01:00Z', author_id: 'me' }),
      ],
      'me',
    );
    expect(rooted.map((c) => c.id)).toEqual(['mine', 'c2', 'c1']);
  });

  it('merges a later page so a reply attaches to a root from the earlier page', () => {
    const first = nestCommentRows([
      node({ id: 'c1', parent_id: null, created_at: '2026-01-01T00:00:00Z' }),
      node({ id: 'c2', parent_id: null, created_at: '2026-01-01T00:02:00Z' }),
    ]);
    const merged = mergeCommentPage(first, [
      node({ id: 'r1', parent_id: 'c1', created_at: '2026-01-01T00:03:00Z' }),
    ]);
    // Newest root first (c2), reply hangs under c1.
    expect(merged.map((c) => c.id)).toEqual(['c2', 'c1']);
    expect(merged.find((c) => c.id === 'c1')?.replies?.map((r) => r.id)).toEqual(['r1']);
    expect(flattenCommentNodes(merged)).toHaveLength(3);
  });

  it('preserves in-sheet like/pending state when the same id reappears on a page', () => {
    const existing = nestCommentRows([
      node({ id: 'c1', parent_id: null, created_at: '2026-01-01T00:00:00Z', isLiked: true, likes_count: 4, pending: true }),
    ]);
    const merged = mergeCommentPage(existing, [
      node({ id: 'c1', parent_id: null, created_at: '2026-01-01T00:00:00Z', isLiked: false, likes_count: 3 }),
    ]);
    expect(merged[0].isLiked).toBe(true);
    expect(merged[0].likes_count).toBe(4);
    expect(merged[0].pending).toBe(true);
  });

  it('maps story Worker rows and Supabase author embeds the same way', () => {
    const liked = new Set(['a']);
    const fromStory = commentFromRow({
      id: 'a',
      author_id: 'u',
      parent_id: null,
      content: 'oi',
      created_at: '2026-01-01T00:00:00Z',
      likes_count: 2,
      full_name: 'Ana',
      avatar_url: 'x',
    }, 'story-1', liked);
    expect(fromStory.isLiked).toBe(true);
    expect(fromStory.author.full_name).toBe('Ana');
    expect(fromStory.post_id).toBe('story-1');

    const fromPost = commentFromRow({
      id: 'b',
      author_id: 'u',
      parent_id: null,
      content: 'ola',
      created_at: '2026-01-01T00:00:00Z',
      author: { full_name: 'Rui', avatar_url: '' },
    }, 'post-1', new Set());
    expect(fromPost.isLiked).toBe(false);
    expect(fromPost.author.full_name).toBe('Rui');
  });
});
