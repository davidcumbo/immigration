/**
 * Minimal **bold** marks for product education guides (Business / Ads).
 * No HTML — tokens only. Links stay out of these guides on purpose.
 */

export type GuideToken =
  | { kind: 'text'; text: string }
  | { kind: 'strong'; text: string };

const MARKS = /(\*\*[^*\n]+\*\*)/g;
const STRONG = /^\*\*([^*\n]+)\*\*$/;

export function parseGuideInline(source: string): GuideToken[] {
  const tokens: GuideToken[] = [];
  for (const part of source.split(MARKS)) {
    if (!part) continue;
    const strong = STRONG.exec(part);
    if (strong) {
      tokens.push({ kind: 'strong', text: strong[1] });
      continue;
    }
    tokens.push({ kind: 'text', text: part });
  }
  return tokens;
}

export function guidePlainText(source: string): string {
  return parseGuideInline(source)
    .map((token) => token.text)
    .join('');
}
