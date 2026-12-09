import { describe, expect, it } from 'vitest';
import {
  STORY_LETTERBOX_MIRROR,
  STORY_MIRROR_EXPORT_CSS_WIDTH,
  storyMirrorExportBlurPx,
} from './storyReflectiveMirror';

describe('storyMirrorExportBlurPx', () => {
  it('scales CSS blur up for a 1080-wide bake so phone display stays soft', () => {
    const css = STORY_LETTERBOX_MIRROR.blurPx;
    const exportBlur = storyMirrorExportBlurPx(css, 1080);
    expect(exportBlur).toBe(Math.round(css * (1080 / STORY_MIRROR_EXPORT_CSS_WIDTH)));
    expect(exportBlur).toBeGreaterThan(css);
  });

  it('matches CSS blur when export width equals the card CSS width', () => {
    expect(storyMirrorExportBlurPx(28, STORY_MIRROR_EXPORT_CSS_WIDTH)).toBe(28);
  });

  it('refuses non-positive inputs without throwing', () => {
    expect(storyMirrorExportBlurPx(0, 1080)).toBe(0);
    expect(storyMirrorExportBlurPx(28, 0)).toBe(28);
  });
});
