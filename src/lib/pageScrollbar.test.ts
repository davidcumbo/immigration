import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

const css = readSource('src/index.css');

describe('page scrollbar policy', () => {
  it('hides the viewport scrollbar without disabling page scrolling', () => {
    expect(css).toMatch(/html,\s*body\s*\{[^}]*-ms-overflow-style:\s*none;[^}]*scrollbar-width:\s*none;/s);
    expect(css).toMatch(/html::\-webkit-scrollbar,\s*body::\-webkit-scrollbar\s*\{[^}]*display:\s*none;/s);
    expect(css).not.toMatch(/html,\s*body\s*\{[^}]*overflow-y:\s*hidden/s);
  });
});
