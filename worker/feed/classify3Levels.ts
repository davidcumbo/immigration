/**
 * Three-level content classification — prefer free paths; AI only for the ambiguous ~5%.
 *
 * Level 1: publisher / group category (caller supplies publisherTopics).
 * Level 2: keyword match on caption (`keywords.ts`).
 * Level 3: Workers AI (glm) — only when 1+2 empty; batched by cron, never per-request.
 *
 * Results belong in Postgres `path_content_tags` (SoT) and optionally Redis post:data topics.
 */

import { FEED_TOPICS, matchKeywordTopics, type FeedTopic } from './keywords';

export type ClassifyInput = {
  caption?: string | null;
  /** Topics already known from the publisher/group/page (Level 1). */
  publisherTopics?: readonly string[] | null;
  /** Optional transcript from video audio. */
  transcript?: string | null;
};

export type ClassifyResult = {
  topics: FeedTopic[];
  level: 1 | 2 | 3;
  confidence: number;
  /** True when Level 3 AI batch should run later. */
  needsAi: boolean;
};

function asFeedTopics(values: readonly string[] | null | undefined): FeedTopic[] {
  if (!values) return [];
  const allowed = new Set<string>(FEED_TOPICS);
  const out: FeedTopic[] = [];
  for (const raw of values) {
    const t = raw.trim().toLowerCase();
    if (allowed.has(t) && !out.includes(t as FeedTopic)) out.push(t as FeedTopic);
  }
  return out;
}

/** Synchronous Level 1 + 2. Never calls AI. */
export function classifyCheap(input: ClassifyInput): ClassifyResult {
  const level1 = asFeedTopics(input.publisherTopics);
  if (level1.length > 0) {
    return { topics: level1, level: 1, confidence: 0.95, needsAi: false };
  }
  const text = [input.caption, input.transcript].filter(Boolean).join('\n');
  const level2 = matchKeywordTopics(text);
  if (level2.length > 0) {
    return { topics: level2, level: 2, confidence: 0.8, needsAi: false };
  }
  return { topics: [], level: 3, confidence: 0, needsAi: true };
}

/** Prompt body for Level 3 batch — Workers AI (glm), return JSON only. */
export function classifyAiPrompt(caption: string, transcript?: string): string {
  const topics = FEED_TOPICS.join(', ');
  return [
    `Classify this post into JSON: {"topics": string[], "confidence": 0-1}.`,
    `Allowed topics: ${topics}.`,
    `Post caption: ${caption.slice(0, 1500)}.`,
    `Post transcript (if video): ${(transcript ?? '').slice(0, 1500)}.`,
    `Return ONLY JSON.`,
  ].join(' ');
}

/** Parse a Level 3 model reply; refuse anything outside the allow-list. */
export function parseClassifyAiJson(raw: string): { topics: FeedTopic[]; confidence: number } | null {
  // Extract JSON with /\{[\s\S]*\}/ before JSON.parse — never trust model prose wrappers.
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match?.[0]) return null;
  try {
    const parsed = JSON.parse(match[0]) as { topics?: unknown; confidence?: unknown };
    const topics = asFeedTopics(Array.isArray(parsed.topics) ? parsed.topics.map(String) : []);
    const confidence = typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
      ? Math.max(0, Math.min(1, parsed.confidence))
      : topics.length > 0 ? 0.6 : 0;
    if (topics.length === 0) return null;
    return { topics, confidence };
  } catch {
    return null;
  }
}
