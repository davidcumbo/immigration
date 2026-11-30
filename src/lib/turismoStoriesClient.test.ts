/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureStoryPosition, STORY_POSITION_DEADLINE_MS } from './turismoStoriesClient';

describe('captureStoryPosition', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('returns null when geolocation permission is not already granted (no dialog)', async () => {
    vi.stubGlobal('navigator', {
      geolocation: { getCurrentPosition: vi.fn() },
      permissions: {
        query: vi.fn(async () => ({ state: 'prompt' })),
      },
    });
    await expect(captureStoryPosition()).resolves.toBeNull();
    expect(navigator.geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });

  it('times out instead of hanging when a granted GPS never answers', async () => {
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: vi.fn(() => {
          /* never calls back */
        }),
      },
      permissions: {
        query: vi.fn(async () => ({ state: 'granted' })),
      },
    });
    const pending = captureStoryPosition();
    await vi.advanceTimersByTimeAsync(STORY_POSITION_DEADLINE_MS + 10);
    await expect(pending).resolves.toBeNull();
  });
});
