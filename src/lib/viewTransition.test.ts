// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  avatarTransitionName,
  postMediaTransitionName,
  supportsViewTransition,
  withViewTransition,
} from './viewTransition';

describe('viewTransition', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-reduce-motion');
    vi.unstubAllGlobals();
  });

  it('names are stable per id', () => {
    expect(postMediaTransitionName('abc')).toBe('himmih-post-media-abc');
    expect(avatarTransitionName('u1')).toBe('himmih-avatar-u1');
  });

  it('supportsViewTransition is false when reduce-motion is set', () => {
    document.documentElement.setAttribute('data-reduce-motion', 'true');
    expect(supportsViewTransition()).toBe(false);
  });

  it('withViewTransition falls back to sync update when unsupported', () => {
    const update = vi.fn();
    withViewTransition(update);
    expect(update).toHaveBeenCalledOnce();
  });
});
