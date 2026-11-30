import { describe, expect, it } from 'vitest';
import { captureStoryPosition } from './turismoStoriesClient';

describe('captureStoryPosition', () => {
  it('never requests location when publishing a story', async () => {
    await expect(captureStoryPosition()).resolves.toBeNull();
  });
});
