/**
 * Cheap @mentions for comments.
 *
 * Candidates are loaded once from the viewer's accompany graph (never a global
 * profile search). Filtering is local. Persistence is by user_id via
 * register_comment_mentions — the visible @username in the text is display only.
 */

export const MENTION_MAX = 5;
export const MENTION_SUGGEST_LIMIT = 8;
/** One page from list_accompanying — enough for autocomplete, no paging cost. */
export const MENTION_CANDIDATE_FETCH = 80;

export type MentionCandidate = {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string;
};

export type CommentMentionRef = {
  userId: string;
  username: string;
};

const USERNAME_RE = /^[A-Za-z0-9_]{2,32}$/;
const AT_TOKEN_RE = /(^|[^A-Za-z0-9_])@([A-Za-z0-9_]{2,32})\b/g;

export function isMentionUsername(value: string): boolean {
  return USERNAME_RE.test(value);
}

/** Active @query at the caret, if any (e.g. "oi @ma|" → "ma"). */
export function mentionQueryAtCaret(
  text: string,
  caret: number,
): { query: string; start: number; end: number } | null {
  const safeCaret = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, safeCaret);
  const match = before.match(/(^|[\s([{])@([A-Za-z0-9_]{0,32})$/);
  if (!match) return null;
  const atIndex = before.lastIndexOf('@');
  return {
    query: match[2] ?? '',
    start: atIndex,
    end: safeCaret,
  };
}

/** Local prefix filter — no network. Prefer username match, then full name. */
export function filterMentionCandidates(
  candidates: MentionCandidate[],
  query: string,
  limit = MENTION_SUGGEST_LIMIT,
): MentionCandidate[] {
  const q = query.trim().toLowerCase();
  const scored: { c: MentionCandidate; score: number }[] = [];
  for (const c of candidates) {
    const u = c.username.toLowerCase();
    const n = c.fullName.toLowerCase();
    let score = -1;
    if (!q) score = 0;
    else if (u.startsWith(q)) score = 2;
    else if (n.startsWith(q)) score = 1;
    else if (n.includes(q)) score = 0;
    if (score >= 0) scored.push({ c, score });
  }
  scored.sort((a, b) => b.score - a.score || a.c.username.localeCompare(b.c.username));
  return scored.slice(0, limit).map((s) => s.c);
}

export function applyMentionAtCaret(
  text: string,
  caret: number,
  username: string,
): { text: string; caret: number } {
  const active = mentionQueryAtCaret(text, caret);
  if (!active) return { text, caret };
  const insertion = `@${username} `;
  const next = text.slice(0, active.start) + insertion + text.slice(active.end);
  return { text: next, caret: active.start + insertion.length };
}

/**
 * Resolve @tokens in text to user ids using only the local candidate map
 * (username → id). Caps at MENTION_MAX. Never hits the network.
 */
export function resolveMentionIds(
  text: string,
  byUsername: Map<string, MentionCandidate>,
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  AT_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AT_TOKEN_RE.exec(text)) !== null) {
    const username = m[2];
    const hit = byUsername.get(username.toLowerCase());
    if (!hit || seen.has(hit.id)) continue;
    seen.add(hit.id);
    found.push(hit.id);
    if (found.length >= MENTION_MAX) break;
  }
  return found;
}

export type MentionSegment =
  | { kind: 'text'; value: string }
  | { kind: 'mention'; value: string; userId: string; username: string };

/** Split comment body into plain text and linked @mentions. */
export function mentionSegments(
  text: string,
  mentions: CommentMentionRef[],
): MentionSegment[] {
  if (!text) return [];
  const byUser = new Map(
    mentions
      .filter((m) => m.username)
      .map((m) => [m.username.toLowerCase(), m] as const),
  );
  if (byUser.size === 0) return [{ kind: 'text', value: text }];

  const segments: MentionSegment[] = [];
  let last = 0;
  AT_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AT_TOKEN_RE.exec(text)) !== null) {
    const username = m[2];
    const hit = byUser.get(username.toLowerCase());
    const tokenStart = m.index + m[1].length;
    if (tokenStart > last) {
      segments.push({ kind: 'text', value: text.slice(last, tokenStart) });
    }
    if (hit) {
      segments.push({
        kind: 'mention',
        value: `@${username}`,
        userId: hit.userId,
        username: hit.username,
      });
    } else {
      segments.push({ kind: 'text', value: `@${username}` });
    }
    last = tokenStart + username.length + 1;
  }
  if (last < text.length) segments.push({ kind: 'text', value: text.slice(last) });
  return segments;
}
