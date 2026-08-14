// A flag emoji is two Unicode "regional indicator symbol" codepoints (U+1F1E6
// 'A' .. U+1F1FF 'Z'), one per ISO 3166-1 alpha-2 letter — e.g. 🇦🇴 is
// Regional Indicator A + Regional Indicator O. Chrome on Windows has no color
// glyph for that range and falls back to rendering the bare letters ("AO"),
// so country flags need to go through flagcdn.com as images instead. Themed
// (non-country) emoji like 🤝/🌍/💻 aren't in this codepoint range and pass
// through unchanged.
const REGIONAL_INDICATOR_BASE = 0x1f1e6;

export function flagEmojiToCountryCode(flag: string): string | null {
  const codePoints = Array.from(flag);
  if (codePoints.length !== 2) return null;

  const letters = codePoints.map((ch) => ch.codePointAt(0)! - REGIONAL_INDICATOR_BASE);
  if (letters.some((n) => n < 0 || n > 25)) return null;

  return letters.map((n) => String.fromCharCode(65 + n)).join('').toLowerCase();
}
