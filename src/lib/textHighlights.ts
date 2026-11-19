/**
 * In-text highlights: @mentions (linked people) and #hashtags (pink topic tags).
 * Hashtags are display-only — same free-form shape as Paths content tags (2–30).
 */

import {
  mentionSegments,
  type CommentMentionRef,
  type MentionSegment,
} from './commentMentions';

/** Mirrors paths contentTags TAG_RE: letters/digits/_ with optional inner -, 2–30. */
const TAG_BODY_RE = /^[\p{L}\p{N}_](?:[\p{L}\p{N}_-]{0,28}[\p{L}\p{N}_])?$/u;
const HASH_TOKEN_RE = /(^|[^\p{L}\p{N}_#])#([\p{L}\p{N}_][\p{L}\p{N}_-]{0,29})/gu;

export type RichSegment =
  | { kind: 'text'; value: string }
  | { kind: 'mention'; value: string; userId: string; username: string }
  | { kind: 'hashtag'; value: string; tag: string };

function isHashtagBody(tag: string): boolean {
  return tag.length >= 2 && tag.length <= 30 && TAG_BODY_RE.test(tag);
}

/** Split a plain string into text + pink #hashtags (no mentions). */
export function hashtagSegments(text: string): RichSegment[] {
  if (!text) return [];
  const segments: RichSegment[] = [];
  let last = 0;
  HASH_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = HASH_TOKEN_RE.exec(text)) !== null) {
    const tag = m[2];
    const tokenStart = m.index + m[1].length;
    if (!isHashtagBody(tag)) {
      // Skip one char past this `#` so a short/invalid tag cannot re-match forever.
      HASH_TOKEN_RE.lastIndex = tokenStart + 1;
      continue;
    }
    if (tokenStart > last) {
      segments.push({ kind: 'text', value: text.slice(last, tokenStart) });
    }
    segments.push({ kind: 'hashtag', value: `#${tag}`, tag });
    last = tokenStart + tag.length + 1;
  }
  if (last < text.length) segments.push({ kind: 'text', value: text.slice(last) });
  return segments.length ? segments : [{ kind: 'text', value: text }];
}

function expandHashtagsInSegments(parts: MentionSegment[]): RichSegment[] {
  const out: RichSegment[] = [];
  for (const part of parts) {
    if (part.kind === 'mention') {
      out.push(part);
      continue;
    }
    out.push(...hashtagSegments(part.value));
  }
  return out;
}

/**
 * Mentions first (known user ids), then #hashtags inside the leftover plain text.
 * Unknown @tokens stay plain so they can still pick up a # inside them (rare).
 */
export function richTextSegments(
  text: string,
  mentions: CommentMentionRef[] = [],
): RichSegment[] {
  if (!text) return [];
  if (!mentions.length) return hashtagSegments(text);
  return expandHashtagsInSegments(mentionSegments(text, mentions));
}

/** Search path for a tap on a pink #tag. */
export function hashtagSearchPath(tag: string): string {
  const clean = tag.replace(/^#+/, '').trim();
  return `/search?q=${encodeURIComponent(`#${clean}`)}`;
}
