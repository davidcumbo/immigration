export const TEXT_LIMITS = {
  short: 500,
  message: 6000,
  rich: 50000,
  // The browser has always sent up to 18,000 characters here (Panfilo's discovery prompt
  // carries the journey state, documents and catalogue at its end), while the server cut at
  // 8,000 — silently dropping exactly that state. One limit, shared by both sides.
  aiSystem: 18000,
  aiTotal: 100000,
  url: 4096,
} as const;

const DISALLOWED_TEXT_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

/** Characters as Postgres's char_length counts them (code points): an emoji is one, not two. */
export function codePointLength(text: string): number {
  return Array.from(text).length;
}

/**
 * A web address written into free text — the rule the database applies where a field must not send
 * people elsewhere (review_submit, paths_clean_route_phrase).
 */
export function containsWebAddress(text: string): boolean {
  return /(https?:\/\/|www\.)/i.test(text);
}

/**
 * A search term safe to put inside a PostgREST filter (`.or('name.ilike.%term%,…')`). That filter is a
 * small language where commas, parentheses, double quotes and backslashes are structure: a term that
 * kept them could add a clause of its own. They become spaces; control characters go, the rest is
 * normalised and cut to `maxLength`.
 */
export function postgrestSearchTerm(value: unknown, maxLength = 80): string {
  return normalizeUserText(value, maxLength).replace(/[,()"\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function normalizeUserText(value: unknown, maxLength: number = TEXT_LIMITS.message): string {
  if (typeof value !== 'string' || maxLength <= 0) return '';
  let normalized = value.replace(DISALLOWED_TEXT_CONTROLS, '');
  try {
    normalized = normalized.normalize('NFC');
  } catch {
    // Keep the already-cleaned string if a runtime cannot normalize it.
  }
  if (normalized.length <= maxLength) return normalized;
  return Array.from(normalized).slice(0, maxLength).join('');
}

const ALLOWED_INLINE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/heic',
  'application/pdf',
]);
const MAX_AI_TURNS = 20;
const MAX_AI_PARTS_PER_TURN = 24;

/**
 * Ceiling for one inline attachment, in base64 characters (about 293 KiB of file). The Worker
 * refuses a request whose attachment does not fit (see sanitizeAiContentsWithReport), and the
 * browser shrinks files to fit before sending (src/lib/aiInlineFile.ts) — one number for both.
 */
export const AI_INLINE_DATA_MAX_CHARS = 400000;

function cleanInlineData(part: any): { inlineData: { mimeType: string; data: string } } | null {
  const source = part?.inlineData ?? part?.inline_data;
  const mimeType = source?.mimeType ?? source?.mime_type;
  const data = source?.data;
  if (
    typeof mimeType !== 'string' ||
    !ALLOWED_INLINE_MIME_TYPES.has(mimeType) ||
    typeof data !== 'string' ||
    data.length === 0 ||
    data.length > AI_INLINE_DATA_MAX_CHARS ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(data)
  ) return null;
  return { inlineData: { mimeType, data } };
}

function isAttachmentPart(part: unknown): boolean {
  if (!part || typeof part !== 'object') return false;
  const p = part as Record<string, unknown>;
  return !!(p.inlineData || p.inline_data || p.fileData || p.file_data);
}

export interface SanitizedAiContents {
  contents: Array<{ role?: string; parts: any[] }>;
  /**
   * Attachments the caller sent that did not survive sanitization: too large, a type the
   * model cannot read, malformed base64, a remote file reference, or beyond the turn/part
   * caps. A request with any of these must be refused — answered from the text alone, the
   * model "analyses" a document it never received.
   */
  droppedAttachments: number;
}

export function sanitizeAiContents(contents: unknown): Array<{ role?: string; parts: any[] }> {
  return sanitizeAiContentsWithReport(contents).contents;
}

export function sanitizeAiContentsWithReport(contents: unknown): SanitizedAiContents {
  const initial = typeof contents === 'string'
    ? [{ role: 'user', parts: [{ text: contents }] }]
    : Array.isArray(contents)
      ? contents
      : contents && typeof contents === 'object' && Array.isArray((contents as any).parts)
        ? [{ role: 'user', parts: (contents as any).parts }]
        : [];

  let remainingText = TEXT_LIMITS.aiTotal;
  const result: Array<{ role?: string; parts: any[] }> = [];

  // Counted over everything the caller sent, not just the turns kept below, so an attachment
  // pushed out by the turn or part caps is reported as dropped too.
  let sentAttachments = 0;
  for (const item of initial) {
    const parts = item && typeof item === 'object' ? (item as any).parts : null;
    if (Array.isArray(parts)) sentAttachments += parts.filter(isAttachmentPart).length;
  }

  for (const item of initial.slice(-MAX_AI_TURNS)) {
    if (!item || typeof item !== 'object' || !Array.isArray((item as any).parts)) continue;
    const rawRole = (item as any).role;
    const role = rawRole === 'model' || rawRole === 'assistant' ? 'model' : 'user';
    const parts: any[] = [];

    for (const part of (item as any).parts.slice(0, MAX_AI_PARTS_PER_TURN)) {
      if (!part || typeof part !== 'object') continue;
      if (typeof part.text === 'string' && remainingText > 0) {
        const text = normalizeUserText(part.text, Math.min(TEXT_LIMITS.rich, remainingText));
        remainingText -= text.length;
        if (text.trim()) parts.push({ text });
        continue;
      }
      const inline = cleanInlineData(part);
      if (inline) parts.push(inline);
    }

    if (parts.length) result.push({ role, parts });
  }

  const keptAttachments = result.reduce(
    (sum, turn) => sum + turn.parts.filter((part) => 'inlineData' in part).length,
    0,
  );
  return { contents: result, droppedAttachments: sentAttachments - keptAttachments };
}

export function sanitizeAiSystemInstruction(value: unknown): string {
  if (typeof value === 'string') return normalizeUserText(value, TEXT_LIMITS.aiSystem);
  if (value && typeof value === 'object' && Array.isArray((value as any).parts)) {
    return normalizeUserText(
      (value as any).parts
        .filter((part: any) => typeof part?.text === 'string')
        .map((part: any) => part.text)
        .join('\n'),
      TEXT_LIMITS.aiSystem,
    );
  }
  return '';
}
