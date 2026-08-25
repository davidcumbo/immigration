// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { installTextInputSecurity } from './installTextInputSecurity';
import { normalizeUserText, sanitizeAiContents, sanitizeAiSystemInstruction, TEXT_LIMITS } from './textSecurity';

describe('text security', () => {
  it('removes control and bidi spoofing characters while preserving line breaks', () => {
    expect(normalizeUserText('hello\u0000\u202Eworld\nnext')).toBe('helloworld\nnext');
  });

  it('caps text without splitting Unicode code points', () => {
    expect(normalizeUserText('A\u{1F600}B', 2)).toBe('A\u{1F600}');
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
