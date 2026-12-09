/**
 * Comment thread paging helpers for CommentSection.
 *
 * Opening a post/short used to select every row and nest them in one shot. Large
 * threads froze the sheet. Pages of flat rows are merged into the tree as the
 * reader scrolls; nesting is rebuilt from the union so a reply can attach to a
 * parent that arrived on an earlier page.
 *
 * Display order (1.0.183): viewer's own comments first, then newest → oldest.
 */

/** First paint of a thread; older comments load as the reader scrolls. */
export const COMMENT_PAGE_SIZE = 10;

export type CommentAuthor = {
  full_name: string;
  avatar_url: string;
};

export type CommentMention = {
  userId: string;
  username: string;
};

export type CommentBlogMention = {
  articleId: string;
  slug: string;
  title: string;
};

export type CommentNode = {
  id: string;
  post_id: string;
  author_id: string;
  parent_id: string | null;
  content: string;
  /** Voice note URL under /media/audios/… when the comment is audio. */
  media_url?: string | null;
  created_at: string;
  likes_count: number;
  dislikes_count: number;
  isLiked: boolean;
  isDisliked: boolean;
  author: CommentAuthor;
  mentions?: CommentMention[];
  blogMentions?: CommentBlogMention[];
  replies?: CommentNode[];
  pending?: boolean;
};

/** Raw row shape shared by Supabase selects and the story-comments Worker. */
export type CommentRowInput = {
  id: string;
  post_id?: string | null;
  author_id: string;
  parent_id: string | null;
  content: string;
  media_url?: string | null;
  created_at: string;
  likes_count?: number | null;
  dislikes_count?: number | null;
  author?: { full_name?: string | null; avatar_url?: string | null } | null;
  full_name?: string | null;
  avatar_url?: string | null;
};

export function commentFromRow(
  row: CommentRowInput,
  resourceId: string,
  likedIds: Set<string>,
  dislikedIds: Set<string> = new Set(),
): CommentNode {
  const author = row.author
    ? {
        full_name: row.author.full_name ?? '',
        avatar_url: row.author.avatar_url ?? '',
      }
    : {
        full_name: row.full_name ?? '',
        avatar_url: row.avatar_url ?? '',
      };
  return {
    id: row.id,
    post_id: row.post_id ?? resourceId,
    author_id: row.author_id,
    parent_id: row.parent_id,
    content: row.content,
    media_url: row.media_url ?? null,
    created_at: row.created_at,
    likes_count: row.likes_count || 0,
    dislikes_count: row.dislikes_count || 0,
    isLiked: likedIds.has(row.id),
    isDisliked: dislikedIds.has(row.id),
    author,
    replies: [],
  };
}

/** Own first, then newest → oldest (stable on id). */
export function compareComments(
  a: CommentNode,
  b: CommentNode,
  viewerId?: string | null,
): number {
  if (viewerId) {
    const aOwn = a.author_id === viewerId ? 1 : 0;
    const bOwn = b.author_id === viewerId ? 1 : 0;
    if (aOwn !== bOwn) return bOwn - aOwn;
  }
  const byTime = b.created_at.localeCompare(a.created_at);
  return byTime !== 0 ? byTime : b.id.localeCompare(a.id);
}

export function sortCommentNodes(
  nodes: CommentNode[],
  viewerId?: string | null,
): CommentNode[] {
  return [...nodes].sort((a, b) => compareComments(a, b, viewerId));
}

/**
 * Nest a flat list into a root → replies tree. Orphans (parent not in the set)
 * sit at the root until a later page brings the parent; a rebuild then nests them.
 * Roots and each reply list: viewer first, then newest → oldest.
 */
export function nestCommentRows(
  flat: CommentNode[],
  viewerId?: string | null,
): CommentNode[] {
  const map = new Map<string, CommentNode>();
  for (const node of flat) {
    map.set(node.id, { ...node, replies: [] });
  }
  const roots: CommentNode[] = [];
  // Oldest→newest walk so pushing into replies yields newest-last, then we re-sort.
  const ordered = [...map.values()].sort((a, b) => {
    const byTime = a.created_at.localeCompare(b.created_at);
    return byTime !== 0 ? byTime : a.id.localeCompare(b.id);
  });
  for (const node of ordered) {
    if (node.parent_id && map.has(node.parent_id)) {
      map.get(node.parent_id)!.replies!.push(node);
    } else {
      roots.push(node);
    }
  }
  for (const node of map.values()) {
    if (node.replies && node.replies.length > 1) {
      node.replies = sortCommentNodes(node.replies, viewerId);
    }
  }
  return sortCommentNodes(roots, viewerId);
}

/** Flatten a tree back to nodes (for merge / rebuild). Preserves pending + like state. */
export function flattenCommentNodes(nodes: CommentNode[]): CommentNode[] {
  const out: CommentNode[] = [];
  const walk = (list: CommentNode[]) => {
    for (const node of list) {
      out.push(node);
      if (node.replies && node.replies.length > 0) walk(node.replies);
    }
  };
  walk(nodes);
  return out;
}

/**
 * Union existing tree with a newly fetched page. Newer page rows win on
 * content/counts; existing pending / isLiked / isDisliked win when the id was already shown.
 */
export function mergeCommentPage(
  existing: CommentNode[],
  page: CommentNode[],
  viewerId?: string | null,
): CommentNode[] {
  const map = new Map<string, CommentNode>();
  for (const node of flattenCommentNodes(existing)) {
    map.set(node.id, node);
  }
  for (const node of page) {
    const prev = map.get(node.id);
    if (!prev) {
      map.set(node.id, node);
      continue;
    }
    map.set(node.id, {
      ...node,
      // Keep in-sheet state the server page would not know about yet.
      pending: prev.pending,
      isLiked: prev.isLiked,
      isDisliked: prev.isDisliked,
      likes_count: prev.likes_count,
      dislikes_count: prev.dislikes_count,
      mentions: prev.mentions ?? node.mentions,
      replies: [],
    });
  }
  return nestCommentRows([...map.values()], viewerId);
}
