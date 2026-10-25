// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { installNoPageZoom } from './noPageZoom';

// The owner's rule (2026-10-25): the site never zooms — HIMMIH, HIMMIH Business and HIMMIH Ads.
describe('no page zoom', () => {
  it('every document forbids zoom in its viewport', () => {
    for (const page of ['index.html', 'business.html', 'ads.html']) {
      const html = readFileSync(resolve(__dirname, '../..', page), 'utf8');
      const viewport = /<meta name="viewport" content="([^"]+)"/.exec(html)?.[1] ?? '';
      expect(viewport, page).toContain('maximum-scale=1.0');
      expect(viewport, page).toContain('user-scalable=no');
    }
  });

  it('every entry installs it', () => {
    for (const entry of ['src/main.tsx', 'src/business/entry.tsx', 'src/ads/entry.tsx']) {
      expect(readFileSync(resolve(__dirname, '../..', entry), 'utf8'), entry).toMatch(/^installNoPageZoom\(\);$/m);
    }
  });

  it("cancels iOS Safari's pinch gestures and double-tap zoom", () => {
    installNoPageZoom();
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      const event = new Event(type, { cancelable: true });
      document.dispatchEvent(event);
      expect(event.defaultPrevented, type).toBe(true);
    }
    expect(document.documentElement.style.touchAction).toBe('manipulation');
  });
});
