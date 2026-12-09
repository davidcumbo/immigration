/**
 * Level 3 classify batch — Workers AI (glm) for posts that failed Level 1+2.
 *
 * Never runs per request. Fan-out / hydrate enqueue post ids onto Redis
 * `himmi:v2:classify:pending`; the cron pops a bounded batch, runs the injected
 * model caller, writes topics onto post:data (and optionally Postgres via applyTopics).
 */

import { redisCall, type RedisEnv } from '../cache/redis';
import { cacheKeys } from '../cache/keys';
import { getPostData, setPostData } from '../cache/redisStructures';
import { classifyAiPrompt, parseClassifyAiJson } from './classify3Levels';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CLASSIFY_BATCH_LIMIT = 20;

export type ClassifyBatchItem = {
  postId: string;
  caption?: string | null;
  transcript?: string | null;
};

export type ClassifyBatchDeps = {
  /** One Workers AI (glm) call — returns model text or null on failure. */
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
  const n = Math.max(1, Math.min(100, limit));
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
};

/**
 * Pop pending ids → read caption from post:data → glm → write topics on post:data.
 */
export async function runClassifyBatch(
  env: RedisEnv,
  deps: ClassifyBatchDeps,
): Promise<ClassifyBatchOutcome> {
  const ids = await takeClassifyPending(env, deps.limit ?? CLASSIFY_BATCH_LIMIT);
  const outcome: ClassifyBatchOutcome = { pending: ids.length, classified: 0, skipped: 0, failed: 0 };
  if (ids.length === 0) return outcome;

  for (const postId of ids) {
    const data = await getPostData(env, postId);
    const caption = (data?.caption ?? '').trim();
    if (!caption) {
      outcome.skipped += 1;
      continue;
    }
    try {
      const prompt = classifyAiPrompt(caption);
      const raw = await deps.runPrompt(prompt);
      if (!raw) {
        outcome.failed += 1;
        // Re-queue once so a transient AI miss is not lost forever.
        await enqueueClassify(env, postId).catch(() => false);
        continue;
      }
      const parsed = parseClassifyAiJson(raw);
      if (!parsed) {
        outcome.failed += 1;
        continue;
      }
      await setPostData(env, postId, { topics: parsed.topics.join(',') });
      if (deps.applyTopics) {
        await deps.applyTopics(postId, parsed.topics, parsed.confidence).catch(() => false);
      }
      outcome.classified += 1;
    } catch {
      outcome.failed += 1;
    }
  }
  return outcome;
}
