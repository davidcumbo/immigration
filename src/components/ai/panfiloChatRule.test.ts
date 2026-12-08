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
    const turnHosts = sourceFiles(path.join(process.cwd(), 'src'))
      .map((file) => path.relative(process.cwd(), file).split(path.sep).join('/'))
      .filter((file) => /useAssistantTurn\(/.test(readSource(file)));
    expect(turnHosts.sort()).toEqual([
      'src/components/journey/JourneyPrepTab.tsx',
      'src/components/panfilo/PanfiloJourneyKeepAlive.tsx',
    ]);

    // KeepAlive owns the turn so the chat outlives /my-journey; it must not invent a second UI.
    const keepAlive = readSource('src/components/panfilo/PanfiloJourneyKeepAlive.tsx');
    expect(keepAlive).not.toContain('<PanfiloComposer');
    expect(keepAlive).not.toContain('<PanfiloChatHeader');

    // The journey page still draws the shared chat while the keep-alive holds the turn.
    const drawn = [
      'src/components/journey/JourneyPrepTab.tsx',
      'src/pages/MyJourneyPage.tsx',
    ];
    for (const file of drawn) {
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

  it('HIMMIH Business draws Panfilo.ai for business with the same shared parts', () => {
    // A screen that streams a business turn (src/business/panfilo/stream.ts) is a Panfilo.ai chat too.
    const chats = sourceFiles(path.join(process.cwd(), 'src/business'))
      .map((file) => path.relative(process.cwd(), file).split(path.sep).join('/'))
      .filter((file) => /streamPanfiloTurn\(/.test(readSource(file)));
    expect(chats).toEqual(['src/business/panfilo/PanfiloPage.tsx']);
    const source = readSource(chats[0]);
    for (const part of ['<PanfiloChatHeader', '<PanfiloAnswerHeader', '<PanfiloMessageActions', '<PanfiloComposer']) {
      expect(source, part).toContain(part);
    }
    expect(source).toContain('title="Panfilo.ai"');
    expect(source).toContain("from '../../panfiloChat/PanfiloChatParts'");
    // The session's usage line in the composer; no "+" of its own.
    const composer = source.slice(source.indexOf('<PanfiloComposer'), source.indexOf('<PanfiloComposer') + 600);
    expect(composer).toMatch(/usage=\{sessionUsage\(usage\)\}/);
    expect(composer).not.toContain('extra=');
  });

  it('the shared chat carries its own CSS only, so every product draws it the same', () => {
    // HIMMIH Business has its own Tailwind build that never scans src/panfiloChat: a utility class
    // here would style immitrip.com and silently not HIMMIH Business (an avatar 256px wide).
    for (const file of sourceFiles(path.join(process.cwd(), 'src/panfiloChat'))) {
      const source = readSource(path.relative(process.cwd(), file));
      const classes = [...source.matchAll(/className=(?:"([^"]*)"|\{[^}]*?'([^']*)'[^}]*\})/g)]
        .flatMap((match) => (match[1] ?? match[2] ?? '').split(/\s+/))
        .filter(Boolean);
      expect(classes.filter((name) => !name.startsWith('pf-')), file).toEqual([]);
    }
  });

  it('the rule is written down for every session', () => {
    expect(readSource('AGENTS.md')).toContain('**Every Panfilo.ai chat looks the same**');
  });
});
