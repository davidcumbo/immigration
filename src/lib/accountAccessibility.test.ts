// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SAVE_AFTER_MS, adoptAccountAccessibility, deviceAccessibility, onAccessibilityPicked, parseAccountAccessibility,
  resetAccountAccessibilityForTests, settleAccountAccessibility,
} from './accountAccessibility';
import { highContrastChosen, setHighContrast, setTextScale, textScaleChosen } from './visionPreferences';
import { reduceMotionChosen, setReduceMotion } from './reduceMotion';

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: () => {} })) as unknown as typeof window.matchMedia;
  localStorage.clear();
  resetAccountAccessibilityForTests();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('the account\'s value', () => {
  it('reads the database\'s shape, completed with the defaults', () => {
    expect(parseAccountAccessibility({ text_scale: 1.5, high_contrast: true })).toEqual({
      text_scale: 1.5, reading_spacing: false, high_contrast: true, reduce_motion: false, vision_preset: false,
    });
    expect(parseAccountAccessibility({})).toEqual({ text_scale: 1, reading_spacing: false, high_contrast: false, reduce_motion: false, vision_preset: false });
  });

  it('ignores anything else whole, never half-applies it', () => {
    for (const bad of [null, undefined, 'x', [], { text_scale: 3 }, { text_scale: '1.5' }, { high_contrast: 'yes' }, { other: true }]) {
      expect(parseAccountAccessibility(bad), JSON.stringify(bad)).toBeNull();
    }
  });
});

describe('when a session starts', () => {
  it('adopts the account\'s choices on this device', () => {
    expect(settleAccountAccessibility({ text_scale: 2, high_contrast: true, reduce_motion: true })).toBeNull();
    expect([textScaleChosen(), highContrastChosen(), reduceMotionChosen()]).toEqual([2, true, true]);
    expect(document.documentElement.dataset.textScale).toBe('2');
  });

  it('an account that never saved any receives this device\'s — only when they are not the defaults', () => {
    expect(settleAccountAccessibility(null)).toBeNull();
    setTextScale(1.3);
    expect(settleAccountAccessibility(null)).toMatchObject({ text_scale: 1.3 });
  });
});

describe('saving a choice', () => {
  it('saves once the member stops changing things, with every choice', () => {
    const save = vi.fn();
    const stop = onAccessibilityPicked(save);
    setTextScale(1.3);
    setTextScale(1.5);
    setHighContrast(true);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SAVE_AFTER_MS);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ text_scale: 1.5, reading_spacing: false, high_contrast: true, reduce_motion: false, vision_preset: false });
    stop();
  });

  it('reduce motion counts as a choice', () => {
    const save = vi.fn();
    const stop = onAccessibilityPicked(save);
    setReduceMotion(true);
    vi.advanceTimersByTime(SAVE_AFTER_MS);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ reduce_motion: true }));
    stop();
  });

  it('never writes back what it adopted from the account, nor what the account already holds', () => {
    const save = vi.fn();
    const stop = onAccessibilityPicked(save);
    adoptAccountAccessibility({ text_scale: 1.75, reading_spacing: true, high_contrast: false, reduce_motion: true, vision_preset: false });
    vi.advanceTimersByTime(SAVE_AFTER_MS * 2);
    expect(save).not.toHaveBeenCalled();
    expect(deviceAccessibility()).toMatchObject({ text_scale: 1.75, reading_spacing: true, reduce_motion: true });
    // Changed and changed back before the save: nothing new for the account.
    setTextScale(2);
    setTextScale(1.75);
    vi.advanceTimersByTime(SAVE_AFTER_MS);
    expect(save).not.toHaveBeenCalled();
    stop();
  });

  it('stops saving once unsubscribed (signed out)', () => {
    const save = vi.fn();
    const stop = onAccessibilityPicked(save);
    setTextScale(1.5);
    stop();
    vi.advanceTimersByTime(SAVE_AFTER_MS);
    expect(save).not.toHaveBeenCalled();
  });
});
