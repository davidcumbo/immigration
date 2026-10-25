// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installNoPageZoom, undoBrowserPageZoom } from './noPageZoom';

const STANDARD = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover';

/** A phone screen and the viewport Safari gives the page (narrower when page zoom is on). */
function device(screenWidth: number, screenHeight: number, innerWidth: number, innerHeight: number) {
  Object.defineProperty(window.screen, 'width', { configurable: true, value: screenWidth });
  Object.defineProperty(window.screen, 'height', { configurable: true, value: screenHeight });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: innerHeight });
  document.head.innerHTML = `<meta name="viewport" content="${STANDARD}">`;
}
const viewport = () => document.querySelector<HTMLMetaElement>('meta[name="viewport"]')?.content;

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

describe("undoing Safari's page zoom (Business and Ads)", () => {
  afterEach(() => { document.head.innerHTML = ''; });

  it('every entry of Business and Ads undoes it', () => {
    for (const entry of ['src/business/entry.tsx', 'src/ads/entry.tsx']) {
      expect(readFileSync(resolve(__dirname, '../..', entry), 'utf8'), entry).toMatch(/^undoBrowserPageZoom\(\);$/m);
    }
  });

  it('at 300 % (the owner\'s iPhone: a 390 pt screen, a 130 px page) lays the page out at 390 and draws it at a third', () => {
    device(390, 844, 130, 281);
    undoBrowserPageZoom();
    expect(viewport()).toBe('width=390, initial-scale=0.333, minimum-scale=0.333, maximum-scale=0.333, user-scalable=no, viewport-fit=cover');
  });

  it('at 150 %, and turned sideways, at the long side', () => {
    device(390, 844, 260, 563);
    undoBrowserPageZoom();
    expect(viewport()).toContain('width=390, initial-scale=0.667,');
    device(390, 844, 281, 130);
    undoBrowserPageZoom();
    expect(viewport()).toContain('width=844, initial-scale=0.333,');
  });

  it('leaves 100 %, a tablet in Split View and a desktop alone', () => {
    for (const [sw, sh, iw, ih] of [[390, 844, 390, 844], [820, 1180, 400, 1180], [1920, 1080, 1280, 900]]) {
      device(sw, sh, iw, ih);
      undoBrowserPageZoom();
      expect(viewport(), `${sw}x${sh} → ${iw}`).toBe(STANDARD);
    }
  });
});
