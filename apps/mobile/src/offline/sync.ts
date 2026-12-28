/**
 * Sync engine — flush the outbox when the network is back, then refresh
 * the cache. One direction at a time, in creation order, so a like can
 * never overtake the post it belongs to.
 *
 * - Online check is a cheap HEAD against the API base (no NetInfo
 *   dependency in v1; the check fails fast on a dead network).
 * - A flushed item is deleted only after the server answers 2xx.
 * - A failed item stays queued (up to MAX_ATTEMPTS) and is retried with
 *   back-off; nothing is silently dropped.
 * - The server is the source of truth: after a flush, cached feed rows
 *   are replaced by the fresh page, never merged by hand.
 */

import { API_BASE_URL } from '../config';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  listPending,
  markAttempt,
  removeFromOutbox,
  shouldRetry,
  type OutboxItem,
} from './outbox';

export async function isOnline(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    try {
      const res = await fetch(API_BASE_URL, {
        method: 'HEAD',
        signal: controller.signal,
      });
      return res.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

export interface FlushResult {
  sent: number;
  failed: number;
  remaining: number;
}

type Sender = (item: OutboxItem) => Promise<boolean>;

/**
 * Flush pending outbox items with the given sender (which POSTs one item
 * to the Worker and returns true on 2xx). Returns how many were sent.
 */
export async function flushOutbox(
  db: SQLiteDatabase,
  send: Sender,
): Promise<FlushResult> {
  const items = await listPending(db);
  let sent = 0;
  let failed = 0;
  for (const item of items) {
    if (!shouldRetry(item)) {
      failed += 1;
      continue;
    }
    try {
      const ok = await send(item);
      if (ok) {
        await removeFromOutbox(db, item.id);
        sent += 1;
      } else {
        await markAttempt(db, item.id, item.attempts + 1, 'Server rejected');
        failed += 1;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Network error';
      await markAttempt(db, item.id, item.attempts + 1, message);
      failed += 1;
      // A network error aborts the rest of this flush; the queue retries later.
      break;
    }
  }
  const remaining = (await listPending(db)).length;
  return { sent, failed, remaining };
}

/** Cache one feed page, replacing stale rows for the same post ids. */
export async function cacheFeedPosts(
  db: SQLiteDatabase,
  posts: Array<{
    id: string;
    authorId: string;
    authorName: string;
    authorAvatarUrl: string | null;
    text: string;
    imageUrl: string | null;
    videoUrl: string | null;
    likesCount: number;
    commentsCount: number;
    createdAt: string;
    likedByMe: boolean;
  }>,
): Promise<void> {
  const now = Date.now();
  await db.withTransactionAsync(async () => {
    for (const p of posts) {
      await db.runAsync(
        `INSERT OR REPLACE INTO posts
          (id, author_id, author_name, author_avatar_url, text, image_url, video_url,
           likes_count, comments_count, created_at, liked_by_me, cached_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.id,
        p.authorId,
        p.authorName,
        p.authorAvatarUrl,
        p.text,
        p.imageUrl,
        p.videoUrl,
        p.likesCount,
        p.commentsCount,
        p.createdAt,
        p.likedByMe ? 1 : 0,
        now,
      );
    }
  });
}

/** Read the cached feed (newest first), bounded so the list never grows unbounded. */
export async function readCachedFeed(db: SQLiteDatabase, limit = 50) {
  return db.getAllAsync<{
    id: string;
    author_id: string;
    author_name: string;
    author_avatar_url: string | null;
    text: string;
    image_url: string | null;
    video_url: string | null;
    likes_count: number;
    comments_count: number;
    created_at: string;
    liked_by_me: number;
  }>(
    'SELECT * FROM posts ORDER BY created_at DESC LIMIT ?',
    Math.min(100, Math.max(1, limit)),
  );
}
