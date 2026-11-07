// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TEXT_SCALES, VISION_PRESET, applyVisionPreferences, applyVisionPreset, clearVisionPreset, highContrastChosen,
  matchesVisionPreset, readingSpacingChosen, setHighContrast, setReadingSpacing, setTextScale, startVisionPreferences,
  subscribeVisionPreferences, textScaleChosen, visionPresetChosen,
} from './visionPreferences';
import { reduceMotionChosen, setReduceMotion } from './reduceMotion';

let systemMoreContrast = false;
const queryListeners: Array<() => void> = [];
beforeEach(() => {
  systemMoreContrast = false;
  queryListeners.length = 0;
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    get matches() { return query === '(prefers-contrast: more)' && systemMoreContrast; },
    addEventListener: (_: string, listener: () => void) => queryListeners.push(listener),
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  localStorage.clear();
  for (const key of ['textScale', 'readingSpacing', 'contrast', 'reduceMotion'] as const) delete document.documentElement.dataset[key];
});

const root = () => document.documentElement.dataset;

describe('Acessibilidade › Visão', () => {
  it('offers 100% to 200%, and starts at the platform\'s own sizes', () => {
    expect(TEXT_SCALES[0]).toBe(1);
    expect(TEXT_SCALES[TEXT_SCALES.length - 1]).toBe(2);
    expect(textScaleChosen()).toBe(1);
    applyVisionPreferences();
    expect(root().textScale).toBeUndefined();
  });

  it('the text size goes on <html> and is remembered on this device', () => {
    setTextScale(1.5);
    expect(root().textScale).toBe('1.5');
    expect(localStorage.getItem('a11y-text-scale')).toBe('1.5');
    expect(textScaleChosen()).toBe(1.5);
    setTextScale(1);
    expect(root().textScale).toBeUndefined();
    expect(localStorage.getItem('a11y-text-scale')).toBeNull();
  });

  it('an unknown stored size is the platform\'s own', () => {
    localStorage.setItem('a11y-text-scale', '9');
    expect(textScaleChosen()).toBe(1);
  });

  it('reading spacing and high contrast switch on and off', () => {
    setReadingSpacing(true);
    setHighContrast(true);
    expect(root()).toMatchObject({ readingSpacing: 'true', contrast: 'high' });
    expect([readingSpacingChosen(), highContrastChosen()]).toEqual([true, true]);
    setReadingSpacing(false);
    setHighContrast(false);
    expect(root().readingSpacing).toBeUndefined();
    expect(root().contrast).toBeUndefined();
  });

  it('high contrast is on while the device asks for more contrast, and follows it live', () => {
    systemMoreContrast = true;
    startVisionPreferences();
    expect(root().contrast).toBe('high');
    systemMoreContrast = false;
    for (const listener of queryListeners) listener();
    expect(root().contrast).toBeUndefined();
  });

  it('tells subscribers about every change', () => {
    const seen: number[] = [];
    const stop = subscribeVisionPreferences(() => seen.push(textScaleChosen()));
    setTextScale(1.3);
    setTextScale(2);
    stop();
    setTextScale(1);
    expect(seen).toEqual([1.3, 2]);
  });

  it('a storage that refuses does not break the page', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    expect(() => setHighContrast(true)).not.toThrow();
    spy.mockRestore();
  });
});

describe('the default vision setting', () => {
  it('is off until the member opts in, then sets text at 150%, reading spacing, high contrast and reduced motion', () => {
    expect(visionPresetChosen()).toBe(false);
    applyVisionPreset();
    expect(VISION_PRESET).toEqual({ textScale: 1.5, readingSpacing: true, highContrast: true, reduceMotion: true });
    expect([visionPresetChosen(), matchesVisionPreset()]).toEqual([true, true]);
    expect(root()).toMatchObject({ textScale: '1.5', readingSpacing: 'true', contrast: 'high', reduceMotion: 'true' });
    expect(reduceMotionChosen()).toBe(true);
  });

  it('switching reduce motion off afterwards is a change: subscribers hear it and "Repor" puts it back', () => {
    applyVisionPreset();
    const seen: boolean[] = [];
    const stop = subscribeVisionPreferences(() => seen.push(matchesVisionPreset()));
    setReduceMotion(false);
    expect(seen).toEqual([false]);
    expect([visionPresetChosen(), matchesVisionPreset()]).toEqual([true, false]);
    applyVisionPreset();
    stop();
    expect([reduceMotionChosen(), matchesVisionPreset(), root().reduceMotion]).toEqual([true, true, 'true']);
  });

  it('knows when the member changed it, and "Repor ajuste padrão" puts it back', () => {
    applyVisionPreset();
    setTextScale(2);
    setHighContrast(false);
    expect([visionPresetChosen(), matchesVisionPreset()]).toEqual([true, false]);
    applyVisionPreset();
    expect(matchesVisionPreset()).toBe(true);
    expect(root()).toMatchObject({ textScale: '1.5', contrast: 'high' });
  });

  it('switching it off goes back to the platform\'s own sizes, contrast and motion', () => {
    applyVisionPreset();
    clearVisionPreset();
    expect([visionPresetChosen(), textScaleChosen(), readingSpacingChosen(), highContrastChosen(), reduceMotionChosen()]).toEqual([false, 1, false, false, false]);
    expect(root().reduceMotion).toBeUndefined();
    expect(root().textScale).toBeUndefined();
    expect(root().contrast).toBeUndefined();
  });
});

describe('every text size on immitrip.com scales', () => {
  it('src/index.css has a rule for each size offered', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('src/index.css', 'utf8');
    for (const scale of TEXT_SCALES.slice(1)) {
      expect(css, String(scale)).toContain(`:root[data-text-scale="${scale}"] { --a11y-text: ${scale}; }`);
    }
  });
});
