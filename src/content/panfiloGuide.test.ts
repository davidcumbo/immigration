import { describe, expect, it } from 'vitest';
import { PANFILO_GUIDE, type GuideLang } from './panfiloGuide';

const LANGS: GuideLang[] = ['pt', 'en', 'fr', 'es', 'sw'];
const BANNED = /claude|gemini|glm|haiku|sonnet|gpt-|llama|anthropic|openai|\$\d|100[,.]?000|modelo de linguagem|language model/i;

describe('PANFILO.ai guide', () => {
  it('uses the same sections in every language and names the page PANFILO.ai', () => {
    const ids = PANFILO_GUIDE.pt.sections.map((section) => section.id);
    expect(ids).toEqual(['what', 'problems', 'how', 'usage', 'limits']);
    for (const lang of LANGS) {
      const page = PANFILO_GUIDE[lang];
      expect(page.title).toBe('PANFILO.ai');
      expect(page.sections.map((section) => section.id)).toEqual(ids);
      const text = [page.intro, ...page.sections.flatMap((section) => [section.heading, ...section.paragraphs, ...(section.items ?? [])])].join('\n');
      expect(text, lang).not.toMatch(BANNED);
      expect(text.length, lang).toBeGreaterThan(400);
    }
  });
});
