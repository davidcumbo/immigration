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
import {
  classifyFallbackFromText,
  parseClassifyBatchJsonRobust,
} from './classify';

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

/** Parse a batch model reply: JSON array of {id, topics, confidence}. */
export function parseClassifyBatchJson(
  raw: string,
): Array<{ id: string; topics: FeedTopic[]; confidence: number }> {
  return parseClassifyBatchJsonRobust(raw);
}

/** Apply Level-2 keywords or noticia@0.3 — never re-queue on bad model JSON. */
async function applyFallbackTopics(
  env: RedisEnv,
  row: { id: string; text: string },
  deps: ClassifyBatchDeps,
  reason: string,
): Promise<'classified' | 'failed'> {
  const fallback = classifyFallbackFromText(row.text);
  try {
    await setPostData(env, row.id, { topics: fallback.topics.join(',') });
    if (deps.applyTopics) {
      await deps.applyTopics(row.id, fallback.topics, fallback.confidence).catch(() => false);
    }
    console.log(JSON.stringify({
      msg: 'classify_fallback',
      id: row.id,
      reason,
      topics: fallback.topics,
      confidence: fallback.confidence,
      level: fallback.level,
    }));
    return 'classified';
  } catch {
    return 'failed';
  }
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
      for (const row of chunk) {
        const applied = await applyFallbackTopics(env, row, deps, 'prompt_threw');
        if (applied === 'classified') outcome.classified += 1;
        else {
          outcome.failed += 1;
          failedIds.push({ id: row.id, reason: 'prompt_threw_fallback_failed' });
        }
      }
      continue;
    }
    if (!raw) {
      for (const row of chunk) {
        const applied = await applyFallbackTopics(env, row, deps, 'prompt_empty');
        if (applied === 'classified') outcome.classified += 1;
        else {
          outcome.failed += 1;
          failedIds.push({ id: row.id, reason: 'prompt_empty_fallback_failed' });
        }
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
        // No infinite re-queue: Level 2 keywords, else noticia@0.3.
        const applied = await applyFallbackTopics(env, row, deps, 'missing_from_model_json');
        if (applied === 'classified') outcome.classified += 1;
        else {
          outcome.failed += 1;
          failedIds.push({ id: row.id, reason: 'missing_from_model_json_fallback_failed' });
        }
        continue;
      }
      try {
        await setPostData(env, row.id, { topics: hit.topics.join(',') });
        if (deps.applyTopics) {
          await deps.applyTopics(row.id, hit.topics, hit.confidence).catch(() => false);
        }
        outcome.classified += 1;
      } catch {
        const applied = await applyFallbackTopics(env, row, deps, 'write_failed');
        if (applied === 'classified') outcome.classified += 1;
        else {
          outcome.failed += 1;
          failedIds.push({ id: row.id, reason: 'write_failed_fallback_failed' });
        }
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
