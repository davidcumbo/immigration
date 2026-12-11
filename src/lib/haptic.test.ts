import { afterEach, describe, expect, it, vi } from 'vitest';
import { haptic, hapticLike } from './haptic';

describe('haptic', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls navigator.vibrate when available', () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });
    haptic(10);
    expect(vibrate).toHaveBeenCalledWith(10);
  });

  it('hapticLike is exactly 10ms', () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });
    hapticLike();
    expect(vibrate).toHaveBeenCalledWith(10);
  });

  it('no-ops when vibrate is missing', () => {
    vi.stubGlobal('navigator', {});
    expect(() => hapticLike()).not.toThrow();
  });
});
