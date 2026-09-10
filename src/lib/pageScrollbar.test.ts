import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');

describe('page scrollbar policy', () => {
  it('hides the viewport scrollbar without disabling page scrolling', () => {
    expect(css).toMatch(/html,\s*body\s*\{[^}]*-ms-overflow-style:\s*none;[^}]*scrollbar-width:\s*none;/s);
    expect(css).toMatch(/html::\-webkit-scrollbar,\s*body::\-webkit-scrollbar\s*\{[^}]*display:\s*none;/s);
    expect(css).not.toMatch(/html,\s*body\s*\{[^}]*overflow-y:\s*hidden/s);
  });
});
