/**
 * Cheap @mentions for comments and group chat.
 *
 * Comment candidates: accompany graph. Group candidates: people who already
 * posted in that tema (not the whole group). Filtering is local. Persistence
 * is by user_id via register_*_mentions — the visible @username is display only.
 */

export const MENTION_MAX = 5;
export const MENTION_SUGGEST_LIMIT = 8;
/** One page from list_accompanying — enough for autocomplete, no paging cost. */
export const MENTION_CANDIDATE_FETCH = 80;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fail-closed parse of `?comment=` from a notification deep link. */
export function commentIdFromSearch(value: string | null | undefined): string | null {
  if (!value || !UUID_RE.test(value)) return null;
  return value;
}

/**
 * In-app path stored on the mention notification. Opens the resource and the
 * exact comment (`?comment=`). Journey/story stay null until those surfaces
 * grow a stable deep link.
 */
export function mentionNotificationPath(
  resourceType: 'post' | 'journey' | 'short' | 'story',
  resourceId: string,
  commentId: string,
): string | null {
  if (!UUID_RE.test(resourceId) || !UUID_RE.test(commentId)) return null;
  if (resourceType === 'post') return `/post/${resourceId}?comment=${commentId}`;
  if (resourceType === 'short') return `/shorts/${resourceId}?comment=${commentId}`;
  return null;
}

/** Fail-closed parse of `?message=` from a group-chat mention deep link. */
export function messageIdFromSearch(value: string | null | undefined): string | null {
  if (!value || !UUID_RE.test(value)) return null;
  return value;
}

/** In-app path for a group-chat @mention notification. */
export function messageMentionNotificationPath(
  groupId: string,
  messageId: string,
): string | null {
  if (!UUID_RE.test(groupId) || !UUID_RE.test(messageId)) return null;
  return `/chat-group/${groupId}?message=${messageId}`;
}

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

/** Turn a name / email-ish username into a handle that fits @tokens. */
function slugifyHandle(value: string): string | null {
  const slug = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return slug.length >= 2 ? slug : null;
}

/**
 * Cheap display handle for @mentions. Many profiles still store an email or a
 * spaced name as `username` — those cannot be typed after `@`, so we derive a
 * stable handle locally. Persistence stays by user_id.
 */
export function mentionHandle(input: {
  id: string;
  username?: string | null;
  fullName?: string | null;
}): string | null {
  const rawUser = (input.username || '').trim();
  if (USERNAME_RE.test(rawUser)) return rawUser;

  const emailLocal = rawUser.match(/^([A-Za-z0-9._+-]+)@/i)?.[1];
  if (emailLocal) {
    const cleaned = slugifyHandle(emailLocal);
    if (cleaned) return cleaned;
  }

  const fromUser = slugifyHandle(rawUser);
  if (fromUser) return fromUser;

  const fromName = slugifyHandle(input.fullName || '');
  if (fromName) return fromName;

  const short = input.id.replace(/-/g, '').slice(0, 8);
  return USERNAME_RE.test(short) ? short : null;
}

/** Ensure each handle appears once in a candidate list (first id wins the bare name). */
export function uniquifyMentionHandles(candidates: MentionCandidate[]): MentionCandidate[] {
  const used = new Set<string>();
  const out: MentionCandidate[] = [];
  for (const c of candidates) {
    let handle = c.username;
    const key = handle.toLowerCase();
    if (used.has(key)) {
      const suffix = c.id.replace(/-/g, '').slice(0, 4);
      handle = `${handle.slice(0, Math.max(2, 32 - suffix.length - 1))}_${suffix}`;
    }
    used.add(handle.toLowerCase());
    out.push(handle === c.username ? c : { ...c, username: handle });
  }
  return out;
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

/** Same as resolveMentionIds, with usernames for immediate blue @ paint. */
export function resolveMentionRefs(
  text: string,
  byUsername: Map<string, MentionCandidate>,
): CommentMentionRef[] {
  const ids = resolveMentionIds(text, byUsername);
  if (ids.length === 0) return [];
  const byId = new Map<string, MentionCandidate>();
  for (const c of byUsername.values()) byId.set(c.id, c);
  const refs: CommentMentionRef[] = [];
  for (const id of ids) {
    const hit = byId.get(id);
    if (hit) refs.push({ userId: hit.id, username: hit.username });
  }
  return refs;
}

/**
 * Prefer persisted message_mentions; if the row is not attached yet (Realtime
 * beat the RPC), paint from the local candidate map so @ goes blue on send.
 */
export function mentionsForDisplay(
  text: string,
  registered: CommentMentionRef[] | undefined,
  byUsername: Map<string, MentionCandidate>,
): CommentMentionRef[] {
  if (registered && registered.length > 0) return registered;
  return resolveMentionRefs(text, byUsername);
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
