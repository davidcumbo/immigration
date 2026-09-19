import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readSource } from './readSource';

/**
 * The reader exists to make the source-asserting tests independent of how git checked the repo
 * out. That is a claim about CRLF, so it is tested against a real CRLF file rather than assumed.
 */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'readsource-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const write = (name: string, body: string) => {
  const full = path.join(dir, name);
  fs.writeFileSync(full, body);
  return full;
};

describe('readSource', () => {
  it('reads a CRLF file as LF, so an assertion written with \\n matches', () => {
    const file = write('crlf.ts', 'catch {\r\n    return EMPTY_STATUS;\r\n}\r\n');
    const source = readSource(file);
    expect(source).toContain('catch {\n    return EMPTY_STATUS;');
    expect(source).not.toContain('\r');
  });

  it('leaves an LF file exactly as it is', () => {
    const body = 'const a = 1;\nconst b = 2;\n';
    expect(readSource(write('lf.ts', body))).toBe(body);
  });

  it('keeps a lone CR that is not a line ending', () => {
    // A carriage return inside a string literal is content, not formatting.
    const body = "const warn = 'progress\\r';\n";
    expect(readSource(write('lone-cr.ts', body))).toBe(body);
  });

  it('takes a path relative to the repository root', () => {
    expect(readSource('package.json')).toContain('"name"');
  });

  it('takes an absolute path unchanged, for a caller that walked a directory', () => {
    expect(readSource(path.join(process.cwd(), 'package.json'))).toContain('"name"');
  });
});
