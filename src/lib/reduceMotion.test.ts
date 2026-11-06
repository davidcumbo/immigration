// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyStoredReduceMotion, prefersReducedMotion, reduceMotionChosen, setReduceMotion, subscribeReduceMotion, systemPrefersReducedMotion,
} from './reduceMotion';

describe('reduce motion, the member\'s own switch', () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.reduceMotion;
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
  });
  afterEach(() => {
    setReduceMotion(false);
    vi.unstubAllGlobals();
  });

  it('is off until chosen, then remembered on this device and written on <html>', () => {
    expect(reduceMotionChosen()).toBe(false);
    expect(prefersReducedMotion()).toBe(false);
    setReduceMotion(true);
    expect(reduceMotionChosen()).toBe(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(document.documentElement.dataset.reduceMotion).toBe('true');
    expect(localStorage.getItem('reduce-motion')).toBe('true');
    setReduceMotion(false);
    expect(document.documentElement.dataset.reduceMotion).toBeUndefined();
    expect(localStorage.getItem('reduce-motion')).toBeNull();
  });

  it('follows the system preference as well', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    expect(systemPrefersReducedMotion()).toBe(true);
    expect(reduceMotionChosen()).toBe(false);
    expect(prefersReducedMotion()).toBe(true);
  });

  it('puts the remembered choice on <html> at start, and tells listeners of a change', () => {
    localStorage.setItem('reduce-motion', 'true');
    applyStoredReduceMotion();
    expect(document.documentElement.dataset.reduceMotion).toBe('true');
    const seen: boolean[] = [];
    const stop = subscribeReduceMotion(() => seen.push(reduceMotionChosen()));
    setReduceMotion(false);
    setReduceMotion(true);
    stop();
    setReduceMotion(false);
    expect(seen).toEqual([false, true]);
  });

  it('survives a storage that refuses', () => {
    // The page's own storage class: from Node 25 the global `Storage` is Node's, not jsdom's.
    const storage = Object.getPrototypeOf(localStorage) as Storage;
    const setItem = vi.spyOn(storage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const getItem = vi.spyOn(storage, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(() => setReduceMotion(true)).not.toThrow();
    expect(document.documentElement.dataset.reduceMotion).toBe('true');
    expect(reduceMotionChosen()).toBe(false);
    setItem.mockRestore();
    getItem.mockRestore();
  });
});
