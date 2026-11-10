// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installNativeBridge, resetNativeBridge, type NativeBridge } from './nativeBridge';
import { enterShortsImmersive, leaveShortsImmersive, resetShortsImmersive } from './shortsImmersive';

afterEach(() => {
  resetShortsImmersive();
  resetNativeBridge();
  delete document.documentElement.dataset.shortsImmersive;
});

describe('shorts immersive chrome', () => {
  it('hides the status bar on the first enter and restores it on the last leave', () => {
    const setStatusBarHidden = vi.fn();
    installNativeBridge({ setStatusBarHidden } as unknown as NativeBridge);

    enterShortsImmersive();
    expect(document.documentElement.dataset.shortsImmersive).toBe('1');
    expect(setStatusBarHidden).toHaveBeenCalledWith(true);

    enterShortsImmersive();
    expect(setStatusBarHidden).toHaveBeenCalledTimes(1);

    leaveShortsImmersive();
    expect(document.documentElement.dataset.shortsImmersive).toBe('1');
    expect(setStatusBarHidden).toHaveBeenCalledTimes(1);

    leaveShortsImmersive();
    expect(document.documentElement.dataset.shortsImmersive).toBeUndefined();
    expect(setStatusBarHidden).toHaveBeenLastCalledWith(false);
  });

  it('is a no-op on the web when no bridge is installed', () => {
    enterShortsImmersive();
    expect(document.documentElement.dataset.shortsImmersive).toBe('1');
    leaveShortsImmersive();
    expect(document.documentElement.dataset.shortsImmersive).toBeUndefined();
  });
});
