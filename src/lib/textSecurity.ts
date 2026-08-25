export const TEXT_LIMITS = {
  short: 500,
  message: 6000,
  rich: 50000,
  aiSystem: 8000,
  aiTotal: 100000,
  url: 4096,
} as const;

const DISALLOWED_TEXT_CONTROLS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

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
const MAX_INLINE_DATA_CHARS = 400000;

function cleanInlineData(part: any): { inlineData: { mimeType: string; data: string } } | null {
  const source = part?.inlineData ?? part?.inline_data;
  const mimeType = source?.mimeType ?? source?.mime_type;
  const data = source?.data;
  if (
    typeof mimeType !== 'string' ||
    !ALLOWED_INLINE_MIME_TYPES.has(mimeType) ||
    typeof data !== 'string' ||
    data.length === 0 ||
    data.length > MAX_INLINE_DATA_CHARS ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(data)
  ) return null;
  return { inlineData: { mimeType, data } };
}

export function sanitizeAiContents(contents: unknown): Array<{ role?: string; parts: any[] }> {
  const initial = typeof contents === 'string'
    ? [{ role: 'user', parts: [{ text: contents }] }]
    : Array.isArray(contents)
      ? contents
      : contents && typeof contents === 'object' && Array.isArray((contents as any).parts)
        ? [{ role: 'user', parts: (contents as any).parts }]
        : [];

  let remainingText = TEXT_LIMITS.aiTotal;
  const result: Array<{ role?: string; parts: any[] }> = [];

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
  return result;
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
