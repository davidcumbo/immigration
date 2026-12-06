/** @vitest-environment jsdom */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bindModalKeyboardFit } from './modalKeyboardFit';

describe('bindModalKeyboardFit', () => {
  it('pins the backdrop to visualViewport height and clears on release', () => {
    const backdrop = document.createElement('div');
    const panel = document.createElement('div');
    const body = document.createElement('div');
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: {
        offsetTop: 40,
        height: 420,
        addEventListener() {},
        removeEventListener() {},
      },
    });

    const release = bindModalKeyboardFit({ backdrop, panel, body });
    expect(backdrop.style.top).toBe('40px');
    expect(backdrop.style.height).toBe('420px');
    expect(backdrop.style.bottom).toBe('auto');
    expect(panel.style.maxHeight).toBe('420px');

    release();
    expect(backdrop.style.top).toBe('');
    expect(backdrop.style.height).toBe('');
    expect(panel.style.maxHeight).toBe('');
  });

  it('is wired into Business and Ads Dialog components', () => {
    const biz = fs.readFileSync(path.join(process.cwd(), 'src/business/ui.tsx'), 'utf8');
    const ads = fs.readFileSync(path.join(process.cwd(), 'src/ads/ui.tsx'), 'utf8');
    for (const source of [biz, ads]) {
      expect(source).toContain('bindModalKeyboardFit');
      expect(source).toMatch(/modal-body/);
      expect(source).toMatch(/modal-head/);
    }
  });
});
