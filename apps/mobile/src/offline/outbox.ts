/**
 * Outbox — the offline queue.
 *
 * Every action taken without a network (like, comment, post, message)
 * is stored here first and sent when the network comes back. Each item
 * carries a client-generated id so a retry can never create the same
 * action twice on the server (idempotency key).
 *
 * The pure helpers (buildOutboxItem, shouldRetry, nextBackoffMs) are
 * covered by tests; the SQLite functions are thin wrappers around them.
 */

import type { SQLiteDatabase } from 'expo-sqlite';

export type OutboxKind =
  | 'like'
  | 'comment'
  | 'post'
  | 'message'
  | 'follow';

export interface OutboxItem {
  id: string;
  kind: OutboxKind;
  payload: string;
  createdAt: number;
  attempts: number;
  lastError: string | null;
}

export const MAX_ATTEMPTS = 5;

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function buildOutboxItem(
  kind: OutboxKind,
  payload: Record<string, unknown>,
): OutboxItem {
  return {
    id: newId(),
    kind,
    payload: JSON.stringify(payload),
    createdAt: Date.now(),
    attempts: 0,
    lastError: null,
  };
}

/** Give up after MAX_ATTEMPTS; the item stays in the queue for the user to retry. */
export function shouldRetry(item: OutboxItem): boolean {
  return item.attempts < MAX_ATTEMPTS;
}

/** Exponential back-off: 2s, 4s, 8s, 16s, 32s — capped at 60s. */
export function nextBackoffMs(attempts: number): number {
  return Math.min(60_000, 2_000 * 2 ** Math.max(0, attempts));
}

export async function enqueue(
  db: SQLiteDatabase,
  item: OutboxItem,
): Promise<void> {
  await db.runAsync(
    'INSERT INTO outbox (id, kind, payload, created_at, attempts, last_error) VALUES (?, ?, ?, ?, ?, ?)',
    item.id,
    item.kind,
    item.payload,
    item.createdAt,
    item.attempts,
    item.lastError,
  );
}

export async function listPending(db: SQLiteDatabase): Promise<OutboxItem[]> {
  const rows = await db.getAllAsync<{
    id: string;
    kind: string;
    payload: string;
    created_at: number;
    attempts: number;
    last_error: string | null;
  }>('SELECT * FROM outbox ORDER BY created_at ASC LIMIT 100');
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as OutboxKind,
    payload: r.payload,
    createdAt: r.created_at,
    attempts: r.attempts,
    lastError: r.last_error,
  }));
}

export async function markAttempt(
  db: SQLiteDatabase,
  id: string,
  attempts: number,
  lastError: string | null,
): Promise<void> {
  await db.runAsync(
    'UPDATE outbox SET attempts = ?, last_error = ? WHERE id = ?',
    attempts,
    lastError,
    id,
  );
}

export async function removeFromOutbox(
  db: SQLiteDatabase,
  id: string,
): Promise<void> {
  await db.runAsync('DELETE FROM outbox WHERE id = ?', id);
}

export async function countPending(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM outbox',
  );
  return row?.n ?? 0;
}
