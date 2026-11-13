/**
 * Drain partial tokens the AI runtime left on Redis.
 * Upstash REST cannot SUBSCRIBE; the runtime RPUSHes and the edge LPOPs.
 */

import { threadIdFor } from "./runtimeTurn";

export interface RedisTokenEnv {
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
}

export type DrainedToken = { text: string; index: number };

function listKey(threadId: string): string {
  return `panfilo:tok:${threadId}`;
}

function parseTokenPayload(raw: unknown): DrainedToken | null {
  if (typeof raw !== "string" || !raw) return null;
  try {
    const outer = JSON.parse(raw) as { event?: { type?: unknown; text?: unknown; index?: unknown } };
    const event = outer?.event;
    if (!event || event.type !== "token" || typeof event.text !== "string" || !event.text) return null;
    return { text: event.text, index: typeof event.index === "number" ? event.index : 0 };
  } catch {
    return null;
  }
}

/** Pull up to `limit` token pieces for this thread. Missing Redis returns []. */
export async function drainThreadTokens(
  env: RedisTokenEnv,
  threadId: string,
  limit = 32,
  fetchImpl: typeof fetch = fetch,
): Promise<DrainedToken[]> {
  const base = (env.UPSTASH_REDIS_REST_URL || "").replace(/\/$/, "");
  const token = env.UPSTASH_REDIS_REST_TOKEN || "";
  if (!base || !token || !threadId || limit < 1) return [];
  const key = listKey(threadId);
  const pipeline = Array.from({ length: Math.min(limit, 48) }, () => ["LPOP", key]);
  try {
    const response = await fetchImpl(`${base}/pipeline`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(pipeline),
    });
    if (!response.ok) return [];
    const rows = await response.json().catch(() => null);
    if (!Array.isArray(rows)) return [];
    const out: DrainedToken[] = [];
    for (const row of rows) {
      const value = row && typeof row === "object" ? (row as { result?: unknown }).result : null;
      const piece = parseTokenPayload(value);
      if (piece) out.push(piece);
    }
    return out;
  } catch {
    return [];
  }
}

export function threadIdFromEvent(parts: {
  tenant_id: string;
  case_id: string;
  conversation_id: string;
}): string {
  return threadIdFor(parts.tenant_id, parts.case_id, parts.conversation_id);
}
