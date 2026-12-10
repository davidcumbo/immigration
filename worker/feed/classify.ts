/**
 * Robust classify helpers — never trust raw model prose.
 *
 * Level 3 replies are scraped with /\{[\s\S]*\}/ (or array brackets) before JSON.parse.
 * On parse miss: Level 2 keywords; if still empty → ["noticia"] @ confidence 0.3.
 * Never re-queue forever on bad model JSON.
 */

import { FEED_TOPICS, matchKeywordTopics, type FeedTopic } from './keywords';
import { parseClassifyAiJson } from './classify3Levels';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED = new Set<string>(FEED_TOPICS);

export const CLASSIFY_FALLBACK_TOPIC: FeedTopic = 'noticia';
export const CLASSIFY_FALLBACK_CONFIDENCE = 0.3;

/** Extract first JSON object/array blob from model text (dotall /\{[\s\S]*\}/). */
export function extractJsonBlob(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const text = raw.trim();
  // Use the first JSON value opener so nested ["humor"] inside an object is not preferred.
  const first = text.search(/[\[{]/);
  if (first < 0) return null;
  const slice = text.slice(first);
  if (slice[0] === '[') {
    const arr = slice.match(/\[[\s\S]*\]/);
    return arr?.[0] ?? null;
  }
  const obj = slice.match(/\{[\s\S]*\}/);
  return obj?.[0] ?? null;
}

function asFeedTopics(values: unknown): FeedTopic[] {
  if (!Array.isArray(values)) return [];
  const out: FeedTopic[] = [];
  for (const raw of values) {
    const t = String(raw).trim().toLowerCase();
    if (ALLOWED.has(t) && !out.includes(t as FeedTopic)) out.push(t as FeedTopic);
  }
  return out;
}

/**
 * Level-2 keyword fallback, else soft default noticia@0.3 — always returns topics.
 * Used when Level 3 JSON is missing/unparseable so the id is never stuck in re-queue.
 */
export function classifyFallbackFromText(text: string): { topics: FeedTopic[]; confidence: number; level: 2 | 'default' } {
  const keywords = matchKeywordTopics(text ?? '');
  if (keywords.length > 0) {
    return { topics: keywords, confidence: 0.8, level: 2 };
  }
  return {
    topics: [CLASSIFY_FALLBACK_TOPIC],
    confidence: CLASSIFY_FALLBACK_CONFIDENCE,
    level: 'default',
  };
}

/** Parse batch model reply with robust extract; empty array when nothing usable. */
export function parseClassifyBatchJsonRobust(
  raw: string,
): Array<{ id: string; topics: FeedTopic[]; confidence: number }> {
  const blob = extractJsonBlob(raw) ?? raw;
  const startArr = blob.indexOf('[');
  const endArr = blob.lastIndexOf(']');
  if (startArr >= 0 && endArr > startArr) {
    try {
      const parsed = JSON.parse(blob.slice(startArr, endArr + 1)) as unknown;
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
      /* fall through */
    }
  }
  const single = parseClassifyAiJson(blob);
  return single ? [{ id: '', topics: single.topics, confidence: single.confidence }] : [];
}
