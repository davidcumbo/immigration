import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * "Todo chat de Panfilo será assim" (the owner, 2026-10-30; AGENTS.md "Panfilo.ai chats"): every
 * screen that streams a Panfilo.ai conversation draws it with the shared PanfiloChat components.
 */
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [full] : [];
  });
}

describe('every Panfilo.ai chat uses the shared chat interface', () => {
  it('a screen that runs a Panfilo.ai conversation draws it with PanfiloChat', () => {
    const chats = sourceFiles(path.join(process.cwd(), 'src'))
      .map((file) => path.relative(process.cwd(), file).split(path.sep).join('/'))
      .filter((file) => /useAssistantTurn\(/.test(readSource(file)));
    expect(chats.sort()).toEqual(['src/components/journey/JourneyPrepTab.tsx', 'src/pages/MyJourneyPage.tsx']);
    for (const file of chats) {
      const source = readSource(file);
      for (const part of ['<PanfiloChatHeader', '<PanfiloAnswerHeader', '<PanfiloMessageActions', '<PanfiloComposer']) {
        expect(source, `${file} ${part}`).toContain(part);
      }
      expect(source, file).toContain('title="Panfilo.ai"');
      expect(source, file).not.toContain('<AiUsagePill');
      // The usage line lives in the composer, left of the microphone.
      expect(source.slice(source.indexOf('<PanfiloComposer'), source.indexOf('<PanfiloComposer') + 900), file).toMatch(/usage=\{\w+\}/);
    }
  });

  it('the rule is written down for every session', () => {
    expect(readSource('AGENTS.md')).toContain('**Every Panfilo.ai chat looks the same**');
  });
});
