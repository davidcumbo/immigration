// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { openSafeExternalUrl } from './openSafeExternalUrl';

describe('openSafeExternalUrl', () => {
  it('opens a validated URL without opener access', () => {
    const opened = { opener: window } as Window;
    const spy = vi.spyOn(window, 'open').mockReturnValue(opened);
    expect(openSafeExternalUrl('https://example.com')).toBe(true);
    expect(spy).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener,noreferrer');
    expect(opened.opener).toBeNull();
    spy.mockRestore();
  });

  it('does not call window.open for an unsafe URL', () => {
    const spy = vi.spyOn(window, 'open');
    expect(openSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
