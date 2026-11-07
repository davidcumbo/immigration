/**
 * The two REQUIRED Paths fields on a Short and on an external video post (owner, 2026-10-06):
 * hashtags the author chooses freely, and a direction phrase ("de Angola para Portugal").
 *
 * These rules MIRROR the database's (`paths_clean_hashtags`, `paths_clean_route_phrase` in
 * migration 20261006120000), which is the control: this file only lets the screen say what
 * is wrong before anything is sent. The database also resolves the phrase to countries and
 * recomputes them itself — nothing about countries is ever sent from here.
 */
import { containsWebAddress } from '../textSecurity';

export const CONTENT_TAGS_MAX = 10;
export const ROUTE_PHRASE_MIN = 5;
export const ROUTE_PHRASE_MAX = 120;

/** Any language's letters and digits, "_" and an inner "-": 2–30 characters. */
const TAG_RE = /^[\p{L}\p{N}_](?:[\p{L}\p{N}_-]{0,28})[\p{L}\p{N}_]$/u;

export type ContentTagsError =
  | 'paths_hashtags_required'
  | 'paths_hashtags_invalid'
  | 'paths_hashtags_too_many'
  | 'paths_route_required'
  | 'paths_route_too_short'
  | 'paths_route_too_long'
  | 'paths_route_invalid';

const fold = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * "#Portugal #emigrar, trabalho" -> ['Portugal', 'emigrar', 'trabalho'].
 * Separated by spaces or commas; "#" optional; repeats (ignoring case and accents) dropped.
 */
export function parseHashtags(input: string): { tags: string[]; invalid: string[] } {
  const tags: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.split(/[\s,;]+/)) {
    const tag = raw.trim().replace(/^#+/, '').trim();
    if (!tag) continue;
    if (!TAG_RE.test(tag)) {
      invalid.push(raw.trim());
      continue;
    }
    const key = fold(tag);
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return { tags, invalid };
}

export function hashtagsError(input: string): ContentTagsError | null {
  const { tags, invalid } = parseHashtags(input);
  if (invalid.length > 0) return 'paths_hashtags_invalid';
  if (tags.length === 0) return 'paths_hashtags_required';
  if (tags.length > CONTENT_TAGS_MAX) return 'paths_hashtags_too_many';
  return null;
}

export function cleanRoutePhrase(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

export function routePhraseError(input: string): ContentTagsError | null {
  const phrase = cleanRoutePhrase(input);
  if (!phrase) return 'paths_route_required';
  if (phrase.length < ROUTE_PHRASE_MIN) return 'paths_route_too_short';
  if (phrase.length > ROUTE_PHRASE_MAX) return 'paths_route_too_long';
  if (/[<>{}]/.test(phrase) || containsWebAddress(phrase) || /[\u0000-\u001f\u007f]/.test(phrase)) {
    return 'paths_route_invalid';
  }
  return null;
}

/** The server's code inside an error (PostgREST puts the RAISE text in `message`). */
export function contentTagsErrorFrom(error: unknown): ContentTagsError | null {
  const message = (error as { message?: unknown } | null)?.message;
  if (typeof message !== 'string') return null;
  const match = message.match(/paths_(hashtags|route)_[a-z_]+/);
  return match ? (match[0] as ContentTagsError) : null;
}

/** i18n key for a code, with a Portuguese fallback for t()'s empty-string case. */
export const CONTENT_TAGS_MESSAGES: Record<ContentTagsError, [key: string, fallback: string]> = {
  paths_hashtags_required: ['contentTagsHashtagsRequired', 'Escreve pelo menos uma hashtag.'],
  paths_hashtags_invalid: ['contentTagsHashtagsInvalid', 'Cada hashtag deve ter 2 a 30 letras ou números, sem símbolos nem links.'],
  paths_hashtags_too_many: ['contentTagsHashtagsTooMany', 'Máximo de 10 hashtags.'],
  paths_route_required: ['contentTagsRouteRequired', 'Escreve a frase de direção (ex.: de Angola para Portugal).'],
  paths_route_too_short: ['contentTagsRouteTooShort', 'A frase de direção é demasiado curta.'],
  paths_route_too_long: ['contentTagsRouteTooLong', 'A frase de direção tem no máximo 120 caracteres.'],
  paths_route_invalid: ['contentTagsRouteInvalid', 'A frase de direção não pode ter links nem símbolos especiais.'],
};
