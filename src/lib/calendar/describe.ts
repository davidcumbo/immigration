import type { CalendarEvent } from './types';

/** Used when an event has no end time — long enough to look deliberate. */
export const DEFAULT_DURATION_MINUTES = 120;

/**
 * Upper bound on any single exported field.
 *
 * Calendar clients choke on very large properties, and a long description
 * would otherwise be pushed straight into a URL or a downloaded file. The cap
 * applies to the built description and to each field the generators emit.
 */
export const MAX_FIELD_LENGTH = 4000;

/** Newline, the one control character worth keeping in a description. */
const LF = '\n';

/**
 * Strips characters that carry structural meaning in the target formats, and
 * normalizes Unicode.
 *
 * Line breaks are the important case. A raw newline inside an ICS property
 * terminates it, letting the remainder be parsed as fresh iCalendar properties
 * (ICS injection); in a URL the same character enables CRLF tricks. Real line
 * breaks survive here only because the ICS writer escapes them itself — every
 * other C0/C1 control, plus U+2028/U+2029, is removed.
 *
 * Filtering is done by code point rather than a literal character class so
 * this source file stays plain ASCII and cannot be corrupted by an editor or
 * a tool that rewrites unusual bytes.
 */
export function sanitizeText(value: string | null | undefined, maxLength = MAX_FIELD_LENGTH): string {
  if (value == null) return '';
  let text = String(value);

  // NFC keeps visually identical strings byte-identical, so a decomposed
  // sequence cannot slip past a later comparison or truncate mid-glyph.
  try {
    text = text.normalize('NFC');
  } catch {
    // A malformed sequence can throw; continuing is safe because the control
    // filter below is what actually protects the output.
  }

  text = text.replace(/\r\n?/g, LF);

  text = Array.from(text)
    .filter((ch) => {
      if (ch === LF) return true;
      const code = ch.codePointAt(0) ?? 0;
      if (code <= 0x1f) return false;
      if (code >= 0x7f && code <= 0x9f) return false;
      return code !== 0x2028 && code !== 0x2029;
    })
    .join('');

  if (text.length > maxLength) {
    text = `${text.slice(0, maxLength - 1)}…`;
  }
  return text.trim();
}

/**
 * Builds the calendar description from public event data only.
 *
 * Assembled from the normalized CalendarEvent rather than a raw database row,
 * so participant lists, QR secrets, contribution amounts and internal ids are
 * simply not reachable from here.
 *
 * The organizer's name stands on its own line, with no label: the generators have no language, and a
 * label fixed in one would be wrong in the other three.
 */
export function buildDescription(event: CalendarEvent): string {
  const parts: string[] = [];

  const description = sanitizeText(event.description);
  if (description) parts.push(description);

  const organizer = sanitizeText(event.organizer, 200);
  if (organizer) parts.push(organizer);

  const url = safeHttpUrl(event.url);
  if (url) parts.push(url);

  return sanitizeText(parts.join('\n\n'));
}

/**
 * Returns the URL only if it is a plain http(s) link.
 *
 * Blocks `javascript:`, `data:` and similar schemes from reaching a calendar
 * entry, where clients commonly render the URL property as a clickable link.
 */
export function safeHttpUrl(value: string | null | undefined): string {
  if (!value) return '';
  try {
    const parsed = new URL(String(value));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}
