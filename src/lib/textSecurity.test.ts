// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { installTextInputSecurity } from './installTextInputSecurity';
import {
  AI_INLINE_DATA_MAX_CHARS,
  normalizeUserText,
  postgrestSearchTerm,
  sanitizeAiContents,
  sanitizeAiContentsWithReport,
  sanitizeAiSystemInstruction,
  TEXT_LIMITS,
} from './textSecurity';

describe('text security', () => {
  it('removes control and bidi spoofing characters while preserving line breaks', () => {
    expect(normalizeUserText('hello\u0000\u202Eworld\nnext')).toBe('helloworld\nnext');
  });

  it('caps text without splitting Unicode code points', () => {
    expect(normalizeUserText('A\u{1F600}B', 2)).toBe('A\u{1F600}');
  });

  it('keeps a search term from adding a clause to a PostgREST filter', () => {
    // Commas, parentheses, quotes and backslashes are the filter language's structure.
    expect(postgrestSearchTerm('x%,role.eq.admin')).toBe('x% role.eq.admin');
    expect(postgrestSearchTerm('a),or(id.neq.0')).toBe('a or id.neq.0');
    expect(postgrestSearchTerm('"quoted"\\ back')).toBe('quoted back');
    expect(postgrestSearchTerm('  Ana   Ferreira‮ ')).toBe('Ana Ferreira');
    expect(postgrestSearchTerm('é'.repeat(200))).toHaveLength(80);
    expect(postgrestSearchTerm(42)).toBe('');
  });

  it('allowlists and bounds AI request structures', () => {
    const result = sanitizeAiContents([{
      role: 'user',
      parts: [
        { text: 'safe\u202E prompt' },
        { executableCode: { code: 'attack()' } },
        { fileData: { fileUri: 'http://127.0.0.1/private' } },
        { inlineData: { mimeType: 'text/html', data: 'PHNjcmlwdD4=' } },
        { inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } },
      ],
    }]);
    expect(result).toEqual([{ role: 'user', parts: [{ text: 'safe prompt' }, { inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } }] }]);
    expect(sanitizeAiSystemInstruction({ parts: [{ text: 'x\u202Ey' }] })).toBe('xy');
  });

  describe('attachment report (a dropped attachment must never pass as text-only)', () => {
    const image = (data: string, mimeType = 'image/jpeg') => ({ inlineData: { mimeType, data } });

    it('reports nothing dropped for valid attachments and plain prompts', () => {
      expect(sanitizeAiContentsWithReport('just text').droppedAttachments).toBe(0);
      const report = sanitizeAiContentsWithReport([{ role: 'user', parts: [{ text: 'look' }, image('aGVsbG8=')] }]);
      expect(report.droppedAttachments).toBe(0);
      expect(report.contents[0].parts).toHaveLength(2);
    });

    it('counts an attachment over the size ceiling as dropped', () => {
      const oversized = 'A'.repeat(AI_INLINE_DATA_MAX_CHARS + 4);
      const report = sanitizeAiContentsWithReport({ parts: [{ text: 'analyse this passport' }, image(oversized)] });
      expect(report.droppedAttachments).toBe(1);
      expect(report.contents).toEqual([{ role: 'user', parts: [{ text: 'analyse this passport' }] }]);
    });

    it('accepts an attachment exactly at the ceiling', () => {
      const atLimit = 'A'.repeat(AI_INLINE_DATA_MAX_CHARS);
      expect(sanitizeAiContentsWithReport({ parts: [image(atLimit)] }).droppedAttachments).toBe(0);
    });

    it('counts unreadable types, malformed base64 and remote file references as dropped', () => {
      const report = sanitizeAiContentsWithReport([{
        role: 'user',
        parts: [
          image('PHNjcmlwdD4=', 'text/html'),
          image('not base64!'),
          { inline_data: { mime_type: 'application/msword', data: 'aGVsbG8=' } },
          { fileData: { fileUri: 'https://example.test/doc.pdf' } },
        ],
      }]);
      expect(report.droppedAttachments).toBe(4);
    });

    it('counts attachments pushed out by the turn cap', () => {
      const turns = Array.from({ length: 25 }, (_, index) => ({
        role: 'user',
        parts: index === 0 ? [image('aGVsbG8=')] : [{ text: `turn ${index}` }],
      }));
      expect(sanitizeAiContentsWithReport(turns).droppedAttachments).toBe(1);
    });

    it('keeps sanitizeAiContents returning only the contents', () => {
      expect(sanitizeAiContents('hi')).toEqual(sanitizeAiContentsWithReport('hi').contents);
    });
  });

  it('gives AI system prompts the same ceiling the browser sends', () => {
    expect(TEXT_LIMITS.aiSystem).toBe(18000);
    expect(sanitizeAiSystemInstruction('x'.repeat(20000))).toHaveLength(18000);
  });

  it('protects existing and dynamically inserted text fields', async () => {
    document.body.innerHTML = '<input id="name"><textarea id="message"></textarea><input id="password" type="password">';
    const uninstall = installTextInputSecurity();
    expect((document.querySelector('#name') as HTMLInputElement).maxLength).toBe(TEXT_LIMITS.short);
    expect((document.querySelector('#message') as HTMLTextAreaElement).maxLength).toBe(TEXT_LIMITS.message);
    expect((document.querySelector('#password') as HTMLInputElement).maxLength).toBe(-1);

    const input = document.querySelector('#name') as HTMLInputElement;
    input.value = 'safe\u202Etext';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    expect(input.value).toBe('safetext');

    const dynamic = document.createElement('textarea');
    document.body.appendChild(dynamic);
    await Promise.resolve();
    expect(dynamic.maxLength).toBe(TEXT_LIMITS.message);
    uninstall();
  });
});
