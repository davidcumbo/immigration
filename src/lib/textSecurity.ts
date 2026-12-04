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
 * Whether free text holds the control / bidi characters `enforce_platform_text_safety`
 * refuses. Mirrored here so an editor can explain the rule before the insert fails.
 * (The `/g` flag makes `.test` stateful — always reset before reading.)
 */
export function containsDisallowedTextControls(text: string): boolean {
  DISALLOWED_TEXT_CONTROLS.lastIndex = 0;
  return DISALLOWED_TEXT_CONTROLS.test(text);
}

/**
 * A web address written into free text — the rule the database applies where a field must not send
 * people elsewhere (review_submit, paths_clean_route_phrase).
 */
export function containsWebAddress(text: string): boolean {
  return /(https?:\/\/|www\.)/i.test(text);
}

/** An e-mail address: letters and digits of any script, as the database's [[:alnum:]] reads them. */
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/u;
/** A run of digits with the spaces, dots, dashes and brackets a phone number is written with. */
const DIGIT_RUN = /\+?[0-9][0-9 ().-]{7,}[0-9]/g;
/** Fewer digits in one run is a date, an amount or a postcode; a phone number has at least this many. */
const PHONE_DIGITS_MIN = 9;
/**
 * An IBAN as the database reads one (panfilo_text_ok): with the spaces taken out and the text in
 * capitals, a country, check digits and eleven to thirty more characters — and at least this many
 * digits among them, so that "EM2024FUIPARALISBOA" (a sentence with its spaces removed) or
 * "COVID19 vaccination certificate" is not one.
 */
const IBAN_TOKEN = /[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}/g;
const IBAN_DIGITS_MIN = 10;
/**
 * An IBAN as people write one — groups of four, run together or split by any one character that is
 * not a letter or a digit — for taking one OUT of a text.
 */
const IBAN_WRITTEN = /(?:^|[^\p{L}\p{N}])[A-Z]{2}[0-9]{2}(?:[^\p{L}\p{N}]?[A-Z0-9]{4}){2,7}(?:[^\p{L}\p{N}]?[A-Z0-9]{1,4})?(?![\p{L}\p{N}])/iu;

/**
 * A way to reach or pay someone written into free text — an e-mail, a phone number (nine digits
 * or more in one run, however spaced), an IBAN. The rule the database applies (panfilo_text_ok)
 * to what Panfilo.ai sends a specialist and to what a specialist answers, mirrored here rule for
 * rule so a screen refuses exactly what the server refuses, and nothing else. A web address is
 * containsWebAddress's: the two are checked together wherever text may not send people elsewhere.
 */
export function containsContactDetails(text: string): boolean {
  if (EMAIL.test(text)) return true;
  for (const run of text.match(DIGIT_RUN) ?? []) {
    if (run.replace(/[^0-9]/g, '').length >= PHONE_DIGITS_MIN) return true;
  }
  for (const token of text.replace(/ /g, '').toUpperCase().match(IBAN_TOKEN) ?? []) {
    if (token.replace(/[^0-9]/g, '').length >= IBAN_DIGITS_MIN) return true;
  }
  return false;
}

const WEB_ADDRESS_RUN = /(?:https?:\/\/|www\.)\S+/gi;
/**
 * A phone number as people actually write one, for taking it OUT of a text: digits of any script and
 * kind (full-width, Arabic-Indic, superscript…) grouped with anything that is not a letter — spaces of
 * any kind, dots, dashes, slashes, brackets, underscores, middle dots, commas, colons, marks (the
 * last digit's too: a keycap "8\uFE0F\u20E3"). Wider than DIGIT_RUN on purpose: stripping more of a third party's
 * name costs little, while DIGIT_RUN must refuse exactly what the database refuses.
 */
const DIGIT_RUN_WRITTEN = /\+?\p{N}[^\p{L}]{7,}\p{N}\p{M}*/gu;
/** A modifier letter used as a dash between digits ("912ˍ345ˍ678", "090ー1234ー5678"). */
const SEPARATOR_STAND_IN = /(?<=\p{N}[^\p{L}\p{N}]?)\p{Lm}(?=[^\p{L}\p{N}]?\p{N})/gu;
/** An l, I or O written for 1 or 0 next to a digit ("9l2", "555-O123"), with no letter on its other side ("CO2" stays a word). */
const ONE_STAND_IN = /(?<=\p{N})[lIǀΙІӀ](?!\p{L})|(?<!\p{L})[lIǀΙІӀ](?=\p{N})/gu;
const ZERO_STAND_IN = /(?<=\p{N})[oOοΟоО](?!\p{L})|(?<!\p{L})[oOοΟоО](?=\p{N})/gu;
/** CJK numerals written as a number ("九一二三四五六七八"). */
const CJK_NUMERALS = '〇一二三四五六七八九';
const CJK_NUMBER = /[〇一二三四五六七八九]{3,}/gu;
/**
 * A school or fiscal year (consecutive years: "2025/2026", "2025–2026") or a full date ("12/03/2024",
 * "12.03.2024"), set off in its run by spaces, brackets, a comma or a semicolon.
 */
const RUN_DATE = /(^|[\s(),;])(?:((?:19|20)\d\d)\s*[\/\-‐-―]\s*((?:19|20)\d\d)|(?:0?[1-9]|[12]\d|3[01])([\/.])(?:0?[1-9]|1[0-2])\4(?:19|20)\d\d)(?=[\s(),;]|$)/g;
/** The hour after the dates: "10", "10:30", "10:00 - 11:00". */
const RUN_HOURS = /^(\d{1,2})(?::(\d{2}))?(?:\s+(\d{1,2}):(\d{2}))?$/;
/** Characters that show nothing (soft hyphen, zero-width ones, joiners, variation selectors…). */
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/gu;

const digitCount = (text: string): number => (text.match(/\p{N}/gu) ?? []).length;

/**
 * The text as a phone number is looked for in it: letters that only stand in among digits read as what
 * they stand for. Character for character the same length, so a run found in it is cut from the text
 * itself and a name keeps every letter that is not part of a number.
 */
function digitView(text: string): string {
  return text
    .replace(SEPARATOR_STAND_IN, (letter: string) => '-'.repeat(letter.length))
    .replace(CJK_NUMBER, (numerals: string) => [...numerals].map((numeral) => String(CJK_NUMERALS.indexOf(numeral))).join(''))
    .replace(ONE_STAND_IN, '1')
    .replace(ZERO_STAND_IN, '0');
}

/**
 * Whether a run of nine digits or more is dates, not a phone number: its dates and school years taken
 * out, nothing is left between them, before them at most a code's one digit glued to the letter before
 * the run ("Visto D7 2025/2026"), and after them at most an hour ("12/03/2024 10h", "10 horas", "10:30",
 * "10:00 - 11:00"). Anything else counts: "06/11/2034 56" is a phone number written to look like a date.
 */
function isDateRun(run: string, before: string, after: string): boolean {
  const dates = [...run.matchAll(RUN_DATE)].filter((date) => date[2] === undefined || Number(date[3]) === Number(date[2]) + 1);
  if (dates.length === 0) return false;
  let blanked = run;
  for (const date of dates) {
    const from = (date.index ?? 0) + date[1].length;
    const to = (date.index ?? 0) + date[0].length;
    blanked = `${blanked.slice(0, from)}${' '.repeat(to - from)}${blanked.slice(to)}`;
  }
  const first = (dates[0].index ?? 0) + dates[0][1].length;
  const last = (dates[dates.length - 1].index ?? 0) + dates[dates.length - 1][0].length;
  if (/\p{N}/u.test(blanked.slice(first, last))) return false;
  const head = blanked.slice(0, first).replace(/[^\p{N}]+/gu, ' ').trim();
  if (head !== '' && !(/^\p{N}$/u.test(head) && run.startsWith(head) && /\p{L}$/u.test(before))) return false;
  const tail = blanked.slice(last).replace(/[^\p{N}:]+/gu, ' ').trim();
  if (tail === '') return true;
  const hours = RUN_HOURS.exec(tail);
  if (!hours || [hours[1], hours[3]].some((hour) => hour !== undefined && Number(hour) > 23)
    || [hours[2], hours[4]].some((minutes) => minutes !== undefined && Number(minutes) > 59)) return false;
  return hours[2] !== undefined || /^\s?[hH]/.test(after);
}

function stripOnce(text: string): string {
  const rest = text
    .replace(WEB_ADDRESS_RUN, ' ')
    .replace(new RegExp(EMAIL.source, 'gu'), ' ')
    // The IBAN before the digit runs: its digits would otherwise read as a phone number and leave its country letters behind.
    .replace(new RegExp(IBAN_WRITTEN.source, 'giu'), (match: string) => (
      digitCount(match) < IBAN_DIGITS_MIN ? match : /^[\p{L}\p{N}]/u.test(match) ? ' ' : `${match[0]} `));
  // Found in the digit view, cut from the text: the same positions.
  const view = digitView(rest);
  let out = '';
  let kept = 0;
  for (const found of view.matchAll(DIGIT_RUN_WRITTEN)) {
    const at = found.index ?? 0;
    const run = found[0];
    if (digitCount(run) < PHONE_DIGITS_MIN || isDateRun(run, view.slice(0, at), view.slice(at + run.length))) continue;
    out += `${rest.slice(kept, at)} `;
    kept = at + run.length;
  }
  return out + rest.slice(kept);
}

/**
 * The same text with every way to reach or pay someone taken out — web addresses, e-mails, phone
 * numbers, IBANs — for a third party's words a model will read as data (a specialist's display name
 * in a tool result): what is left can name them, never send anyone elsewhere. Read twice: as written
 * (an address with an invisible character inside is still one unbroken run), then with the invisible
 * characters deleted (what they split — "ana\u200B@x.pt", "912\u200B345\u200B678" — joins up again).
 */
export function stripContactDetails(text: string): string {
  return stripOnce(stripOnce(text.normalize('NFC')).replace(IGNORABLE, ''))
    .replace(/\s+/g, ' ')
    .trim();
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
