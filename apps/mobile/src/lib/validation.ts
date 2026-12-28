/**
 * Input validation — pure functions, no I/O, covered by tests.
 * Everything the user types is checked here before it leaves the phone,
 * and the Worker checks it again server-side (never trust the client).
 */

export const MAX_POST_TEXT = 2000;
export const MAX_COMMENT_TEXT = 500;
export const MAX_MESSAGE_TEXT = 4000;
export const MAX_BIO_TEXT = 150;
export const MIN_PASSWORD_LENGTH = 8;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Strip control characters (never send them to the API). */
export function cleanText(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

export function isValidPassword(value: string): boolean {
  return value.length >= MIN_PASSWORD_LENGTH;
}

export function isValidPostText(value: string): boolean {
  const text = cleanText(value);
  return text.length > 0 && text.length <= MAX_POST_TEXT;
}

export function isValidCommentText(value: string): boolean {
  const text = cleanText(value);
  return text.length > 0 && text.length <= MAX_COMMENT_TEXT;
}

export function isValidMessageText(value: string): boolean {
  const text = cleanText(value);
  return text.length > 0 && text.length <= MAX_MESSAGE_TEXT;
}

export function isValidBio(value: string): boolean {
  return cleanText(value).length <= MAX_BIO_TEXT;
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

/** Clamp a page size to the range the API accepts (1..50). */
export function clampPageSize(size: number): number {
  if (!Number.isFinite(size)) return 10;
  return Math.min(50, Math.max(1, Math.floor(size)));
}
