/**
 * What a Panfilo.ai answer may never show the user, in ONE place:
 *   - internal context a model echoed back (the old "[Current date and time …]" line);
 *   - the markers the journey page turns into UI, while they are still arriving in the stream
 *     ("[FIELD_SE…") or when a model leaves one unclosed;
 *   - the tail of an answer that ran out of room in the middle of a sentence.
 *
 * Shared by the Worker (what it stores, and what the model reads back as history) and the
 * journey page (what it paints). Pure: no React, no DOM, no Supabase — the Worker bundles it.
 */

/** The date line the server used to append to the user's message; models sometimes repeated it. */
const DATE_CONTEXT_RE = /[ \t]*\[(?:Current date and time|Data e hora atuais)[^\]\n]*\]/gi;

/** Discovery markers whose whole body is hidden data (the page renders inputs or saves it). */
export const DISCOVERY_BLOCK_MARKERS = ['FIELD_REQUEST', 'FIELD_SET', 'DOCUMENT_REQUEST'] as const;
/** The interview's coaching block, rendered as its own box once it is complete. */
export const INTERVIEW_BLOCK_MARKERS = ['CORRECT_ANSWER'] as const;

/** Removes internal context a model echoed, and the blank lines it leaves behind. */
export function stripInternalContext(text: string): string {
  return text.replace(DATE_CONTEXT_RE, '').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * For painting an answer that may still be streaming: hides a block marker whose closing tag
 * has not arrived (everything after it is marker data still coming), a lone opening
 * [FINAL_PLAN] tag, and a tag cut at the very end ("[", "[FIELD_", "[/DOCUMENT_REQ"). Complete
 * markers are left for the page's own extractors, which turn them into UI.
 */
export function hideUnfinishedMarkers(
  text: string,
  blockMarkers: ReadonlyArray<string> = DISCOVERY_BLOCK_MARKERS,
): string {
  let out = text;
  for (const marker of blockMarkers) {
    const open = out.lastIndexOf(`[${marker}]`);
    if (open !== -1 && out.indexOf(`[/${marker}]`, open) === -1) out = out.slice(0, open);
  }
  if (/\[FINAL_PLAN\]/i.test(out) && !/\[\/FINAL_PLAN\]/i.test(out)) out = out.replace(/\[FINAL_PLAN\]/i, '');
  return out.replace(/\[\/?[A-Z_]{0,24}$/, '').trimEnd();
}

/** What a page paints for an assistant message: no echoed context, no half-arrived markers. */
export function displayAssistantText(
  text: string,
  blockMarkers: ReadonlyArray<string> = DISCOVERY_BLOCK_MARKERS,
): string {
  return hideUnfinishedMarkers(stripInternalContext(text), blockMarkers);
}

/**
 * An answer the provider stopped because it ran out of room ends mid-sentence ("…procurar um").
 * This cuts it back to the end of its last complete sentence or paragraph, without leaving a
 * half-written marker behind. Returns '' when nothing complete is left.
 */
export function trimToLastCompleteSentence(text: string): string {
  const clean = hideUnfinishedMarkers(text);
  let cut = -1;
  const sentenceEnd = /[.!?…](?:["'”»)\]*_]*)(?=\s|$)/g;
  for (let match = sentenceEnd.exec(clean); match; match = sentenceEnd.exec(clean)) {
    // "1." / "a." opening a list item is numbering, not the end of a sentence.
    const lineStart = clean.lastIndexOf('\n', match.index) + 1;
    if (match[0][0] === '.' && /^\s*(?:\d{1,3}|[a-zA-Z])$/.test(clean.slice(lineStart, match.index))) continue;
    cut = match.index + match[0].length;
  }
  const paragraphEnd = clean.lastIndexOf('\n\n');
  if (paragraphEnd > cut) cut = paragraphEnd;
  if (cut <= 0) return '';
  const kept = clean.slice(0, cut).trimEnd();
  // Never leave an odd number of bold markers ("**Perg" was cut away, its opening "**" was not).
  return (kept.match(/\*\*/g) ?? []).length % 2 === 1 ? kept.replace(/\*\*(?![\s\S]*\*\*)/, '') : kept;
}

/**
 * The final text of a model answer, as stored and shown: internal context removed and, when the
 * provider reports it ran out of room (finish_reason "length"), cut back to its last complete
 * sentence. '' means there is nothing worth keeping (the caller treats the turn as empty).
 */
export function finalizeAssistantText(text: string, finishReason: string | null): string {
  const clean = stripInternalContext(text);
  return finishReason === 'length' ? trimToLastCompleteSentence(clean) : hideUnfinishedMarkers(clean);
}

/** Today's date for a prompt, in the conversation's language: "5 de outubro de 2026". */
export function formatPromptToday(language: string, date: Date = new Date()): string {
  const locale = language === 'en' ? 'en-GB' : language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : language === 'sw' ? 'sw' : 'pt-PT';
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

/**
 * The "now" line the prompts carry, in the conversation's language and the user's time zone:
 * "domingo, 5 de outubro de 2026, 02:28 (Europe/Lisbon)". An invalid date or time zone falls
 * back to UTC rather than failing the turn.
 */
export function formatPromptNow(dateTime: string | null | undefined, timeZone: string | null | undefined, language: string): string {
  const parsed = dateTime ? new Date(dateTime) : new Date();
  const date = Number.isFinite(parsed.getTime()) ? parsed : new Date();
  const locale = language === 'en' ? 'en-GB' : language === 'fr' ? 'fr-FR' : language === 'es' ? 'es-ES' : language === 'sw' ? 'sw' : 'pt-PT';
  const options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' };
  try {
    const zone = timeZone || 'UTC';
    return `${new Intl.DateTimeFormat(locale, { ...options, timeZone: zone }).format(date)} (${zone})`;
  } catch {
    return `${new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(date)} (UTC)`;
  }
}
