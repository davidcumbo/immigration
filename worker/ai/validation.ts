import { normalizeUserText } from "../../src/lib/textSecurity";

/** Bounds for everything the assistant stores or returns. */
export const AI_LIMITS = Object.freeze({
  /** Conversations returned by one list call. */
  conversationPageMax: 50,
  /** Messages returned by one conversation read (the newest ones). */
  messagePageMax: 200,
  /** Conversations included in a data export. */
  exportConversationsMax: 1000,
  titleMaxChars: 120,
  /** Ceiling for one stored message, user or assistant. */
  messageMaxChars: 32_000,
  /** How long a turn may hold the per-user lock before it is considered abandoned. */
  turnLockMaxMs: 5 * 60_000,
  /** Messages a turn reads back as context; the Worker trims further to the model budget. */
  turnHistoryMax: 200,
  /** A conversation's first messages a turn may also read when they fall outside that window. */
  turnHeadMax: 20,
  /** Legacy messages copied into a conversation the first time v2 opens it. */
  importMessagesMax: 300,
  /** A request body the Worker builds for the object (never a client body passed through). */
  objectBodyMaxChars: 2_000_000,
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KIND_RE = /^[a-z0-9_]{1,32}$/;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** A conversation kind as stored ("general", "discovery", …): lowercase, digits, underscore. */
export function isConversationKind(value: unknown): value is string {
  return typeof value === "string" && KIND_RE.test(value);
}

/** A display title: control/bidi characters removed, single-line, bounded. */
export function normalizeTitle(raw: unknown): string {
  return normalizeUserText(raw, AI_LIMITS.titleMaxChars).replace(/\s+/g, " ").trim();
}

/** An integer page size within [1, max], falling back when absent or malformed. */
export function clampPageSize(raw: unknown, max: number, fallback: number): number {
  const value = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(1, Math.trunc(value)));
}

/** A millisecond timestamp cursor, or null. */
export function parseCursor(raw: unknown): number | null {
  if (typeof raw !== "string" || !/^\d{1,15}$/.test(raw)) return null;
  return Number(raw);
}
