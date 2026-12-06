/**
 * Fold settings search text the same way Destinos folds country names: lower-case,
 * strip combining marks, trim — so "definições" finds "Definicoes" and accents match.
 */
export function foldSettingsQuery(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/** True when every query token appears somewhere in the haystack parts (or when query is empty). */
export function settingsRowMatches(query: string, ...parts: Array<string | null | undefined>): boolean {
  const folded = foldSettingsQuery(query);
  if (!folded) return true;
  const hay = foldSettingsQuery(parts.filter((part): part is string => !!part && part.length > 0).join(' '));
  return folded.split(/\s+/).every((token) => hay.includes(token));
}
