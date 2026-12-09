/**
 * Level 3 classify batch — Workers AI (glm) for posts that failed Level 1+2.
 *
 * Never runs per request. Fan-out / hydrate enqueue post ids onto Redis
 * `himmi:v2:classify:pending`; the cron pops a bounded batch and runs ONE model
 * call for the whole batch (not one call per post), then writes topics onto
 * post:data (and optionally Postgres via applyTopics). Already-tagged posts
 * are skipped and never re-classified.
 */

import { redisCall, type RedisEnv } from '../cache/redis';
import { cacheKeys } from '../cache/keys';
import { getPostData, setPostData } from '../cache/redisStructures';
import { FEED_TOPICS, type FeedTopic } from './keywords';
import { parseClassifyAiJson } from './classify3Levels';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Max posts popped per cron tick. */
export const CLASSIFY_BATCH_LIMIT = 100;
/** Max posts per Workers AI call (keeps JSON replies under the completion budget). */
export const CLASSIFY_AI_CHUNK = 20;

export type ClassifyBatchItem = {
  postId: string;
  caption?: string | null;
  transcript?: string | null;
};

export type ClassifyBatchDeps = {
  /** ONE Workers AI (glm) call for the whole batch — returns model text or null on failure. */
  runPrompt: (prompt: string) => Promise<string | null>;
  /** Optional Postgres SoT writer (service RPC from index.ts). */
  applyTopics?: (postId: string, topics: string[], confidence: number) => Promise<boolean>;
  limit?: number;
};

/** Enqueue one post for Level 3. Dedupes by RPUSH + later unique pop. */
export async function enqueueClassify(env: RedisEnv, postId: string): Promise<boolean> {
  if (!UUID_RE.test(postId)) return false;
  const result = await redisCall(env, (redis) => redis.rpush(cacheKeys.classifyPending(), postId));
  return result.ok;
}

/** Pop up to `limit` pending post ids (LPOP pipeline). */
export async function takeClassifyPending(env: RedisEnv, limit = CLASSIFY_BATCH_LIMIT): Promise<string[]> {
  const n = Math.max(1, Math.min(CLASSIFY_BATCH_LIMIT, limit));
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    for (let i = 0; i < n; i += 1) pipeline.lpop<string>(cacheKeys.classifyPending());
    return (await pipeline.exec()) as Array<string | null>;
  });
  if (!result.ok || !Array.isArray(result.value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of result.value) {
    if (typeof raw !== 'string' || !UUID_RE.test(raw) || seen.has(raw)) continue;
    seen.add(raw);
    out.push(raw);
  }
  return out;
}

export type ClassifyBatchOutcome = {
  pending: number;
  classified: number;
  skipped: number;
  failed: number;
  /** One Workers AI call per CLASSIFY_AI_CHUNK (never one call per post). */
  aiCalls: number;
};

/** Build the single batch prompt for up to 100 ambiguous posts. */
export function classifyBatchPrompt(items: ReadonlyArray<{ id: string; text: string }>): string {
  const topics = FEED_TOPICS.join(', ');
  const lines = items.map((row, index) => `${index + 1}. id=${row.id} text=${JSON.stringify(row.text.slice(0, 400))}`);
  return [
    `Classify each post into JSON array: [{"id":"uuid","topics":string[],"confidence":0-1}, ...]`,
    `Allowed topics: ${topics}.`,
    `Return ONLY the JSON array, one object per id, no prose.`,
    `Posts:`,
    ...lines,
  ].join('\n');
}

function asFeedTopics(values: unknown): FeedTopic[] {
  if (!Array.isArray(values)) return [];
  const allowed = new Set<string>(FEED_TOPICS);
  const out: FeedTopic[] = [];
  for (const raw of values) {
    const t = String(raw).trim().toLowerCase();
    if (allowed.has(t) && !out.includes(t as FeedTopic)) out.push(t as FeedTopic);
  }
  return out;
}

/** Parse a batch model reply: JSON array of {id, topics, confidence}. */
export function parseClassifyBatchJson(
  raw: string,
): Array<{ id: string; topics: FeedTopic[]; confidence: number }> {
  const startArr = raw.indexOf('[');
  const endArr = raw.lastIndexOf(']');
  if (startArr >= 0 && endArr > startArr) {
    try {
      const parsed = JSON.parse(raw.slice(startArr, endArr + 1)) as unknown;
      if (!Array.isArray(parsed)) return [];
      const out: Array<{ id: string; topics: FeedTopic[]; confidence: number }> = [];
      for (const row of parsed) {
        if (!row || typeof row !== 'object') continue;
        const id = String((row as { id?: unknown }).id ?? '');
        if (!UUID_RE.test(id)) continue;
        const topics = asFeedTopics((row as { topics?: unknown }).topics);
        if (topics.length === 0) continue;
        const confidenceRaw = (row as { confidence?: unknown }).confidence;
        const confidence = typeof confidenceRaw === 'number' && Number.isFinite(confidenceRaw)
          ? Math.max(0, Math.min(1, confidenceRaw))
          : 0.6;
        out.push({ id, topics, confidence });
      }
      return out;
    } catch {
      /* fall through to single-object parse */
    }
  }
  // Legacy single-object reply (one pending id) — still accept.
  const single = parseClassifyAiJson(raw);
  return single ? [{ id: '', topics: single.topics, confidence: single.confidence }] : [];
}

/**
 * Pop pending ids → read captions from post:data → ONE glm call for the batch → write topics.
 * Posts that already have topics are skipped (never re-classified).
 */
export async function runClassifyBatch(
  env: RedisEnv,
  deps: ClassifyBatchDeps,
): Promise<ClassifyBatchOutcome> {
  const ids = await takeClassifyPending(env, deps.limit ?? CLASSIFY_BATCH_LIMIT);
  const outcome: ClassifyBatchOutcome = {
    pending: ids.length, classified: 0, skipped: 0, failed: 0, aiCalls: 0,
  };
  if (ids.length === 0) return outcome;

  const work: Array<{ id: string; text: string }> = [];
  for (const postId of ids) {
    const data = await getPostData(env, postId);
    if (data?.topics && String(data.topics).trim().length > 0) {
      outcome.skipped += 1;
      continue;
    }
    const caption = (data?.caption ?? '').trim();
    const transcript = (data?.transcript ?? '').trim();
    const text = [caption, transcript].filter(Boolean).join('\n').trim();
    if (!text) {
      outcome.skipped += 1;
      continue;
    }
    work.push({ id: postId, text });
  }
  if (work.length === 0) return outcome;

  const failedIds: Array<{ id: string; reason: string }> = [];
  for (let offset = 0; offset < work.length; offset += CLASSIFY_AI_CHUNK) {
    const chunk = work.slice(offset, offset + CLASSIFY_AI_CHUNK);
    const prompt = classifyBatchPrompt(chunk);
    let raw: string | null = null;
    try {
      raw = await deps.runPrompt(prompt);
      outcome.aiCalls += 1;
    } catch {
      outcome.failed += chunk.length;
      for (const row of chunk) {
        failedIds.push({ id: row.id, reason: 'prompt_threw' });
        await enqueueClassify(env, row.id).catch(() => false);
      }
      continue;
    }
    if (!raw) {
      outcome.failed += chunk.length;
      for (const row of chunk) {
        failedIds.push({ id: row.id, reason: 'prompt_empty' });
        await enqueueClassify(env, row.id).catch(() => false);
      }
      continue;
    }

    const parsed = parseClassifyBatchJson(raw);
    // Single-object legacy: apply topics to the sole work item.
    if (parsed.length === 1 && parsed[0].id === '' && chunk.length === 1) {
      parsed[0].id = chunk[0].id;
    }
    const byId = new Map(parsed.map((row) => [row.id, row]));
    for (const row of chunk) {
      const hit = byId.get(row.id);
      if (!hit) {
        outcome.failed += 1;
        failedIds.push({ id: row.id, reason: 'missing_from_model_json' });
        // Re-queue so a truncated model reply cannot drop the id forever.
        await enqueueClassify(env, row.id).catch(() => false);
        continue;
      }
      try {
        await setPostData(env, row.id, { topics: hit.topics.join(',') });
        if (deps.applyTopics) {
          await deps.applyTopics(row.id, hit.topics, hit.confidence).catch(() => false);
        }
        outcome.classified += 1;
      } catch {
        outcome.failed += 1;
        failedIds.push({ id: row.id, reason: 'write_failed' });
        await enqueueClassify(env, row.id).catch(() => false);
      }
    }
  }
  if (failedIds.length > 0) {
    console.error(JSON.stringify({
      msg: 'classify_batch_failures',
      aiCalls: outcome.aiCalls,
      failed: failedIds,
    }));
  }
  return outcome;
}
