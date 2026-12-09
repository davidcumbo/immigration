import { describe, expect, it } from 'vitest';
import {
  IMAGE_CROP_PRESETS,
  ImageCropPreset,
  PROFILE_CROP_PRESETS,
  cropRatioLabel,
  isProfileCropPreset,
} from './imageCropPresets';

/**
 * The presets are the contract between an upload and the container that will display
 * it: the cropper frames to `aspectRatio` but writes `targetWidth`x`targetHeight`
 * pixels, so if the two ever disagree the saved image is silently squashed — a
 * distortion nothing else in the pipeline would catch, since the file is perfectly
 * valid and object-cover hides it until someone looks closely at a face.
 */

const entries = Object.entries(IMAGE_CROP_PRESETS) as [string, ImageCropPreset][];

describe('image crop presets', () => {
  it('gives every fixed-ratio preset an output box matching its ratio', () => {
    for (const [name, preset] of entries) {
      if (preset.aspectRatio === 'original') continue;
      expect(preset.targetWidth, `${name} has no targetWidth`).toBeGreaterThan(0);
      expect(preset.targetHeight, `${name} has no targetHeight`).toBeGreaterThan(0);
      const boxRatio = preset.targetWidth! / preset.targetHeight!;
      expect(Math.abs(boxRatio - preset.aspectRatio), `${name} box does not match its ratio`).toBeLessThan(0.001);
    }
  });

  it('caps the output of every original-ratio preset', () => {
    for (const [name, preset] of entries) {
      if (preset.aspectRatio !== 'original') continue;
      // Without a cap an 'original' upload is resampled to its own full size, which
      // for a modern phone camera means a multi-megabyte JPEG in a chat bubble.
      expect(preset.maxDimension, `${name} has no maxDimension`).toBeGreaterThan(0);
      expect(preset.targetWidth, `${name} sets a target box it will never use`).toBeUndefined();
      expect(preset.targetHeight, `${name} sets a target box it will never use`).toBeUndefined();
    }
  });

  it('holds the shapes the display surfaces actually use', () => {
    // Pinned deliberately: these are read off the containers that render them, so a
    // change here should follow a change to a layout, never precede one.
    expect(IMAGE_CROP_PRESETS.avatar.aspectRatio).toBe(1);
    expect(IMAGE_CROP_PRESETS.story.aspectRatio).toBeCloseTo(9 / 16);
    expect(IMAGE_CROP_PRESETS.feedAd.aspectRatio).toBeCloseTo(4 / 5);
    // The DV Lottery rejects anything that is not exactly 600x600.
    expect(IMAGE_CROP_PRESETS.dvPhoto.targetWidth).toBe(600);
    expect(IMAGE_CROP_PRESETS.dvPhoto.targetHeight).toBe(600);
  });

  it('labels a fixed preset with its reduced ratio and an original one with nothing', () => {
    expect(cropRatioLabel(IMAGE_CROP_PRESETS.cover)).toBe('16:9');
    expect(cropRatioLabel(IMAGE_CROP_PRESETS.avatar)).toBe('1:1');
    expect(cropRatioLabel(IMAGE_CROP_PRESETS.story)).toBe('9:16');
    expect(cropRatioLabel(IMAGE_CROP_PRESETS.accommodation)).toBe('4:3');
    expect(cropRatioLabel(IMAGE_CROP_PRESETS.chatImage)).toBeNull();
  });

  it('reduces an arbitrary box, which is how the original mode gets its badge', () => {
    // In 'original' mode the box is the decoded image's own size, so the label has to
    // survive numbers that were never chosen for their ratio.
    expect(cropRatioLabel({ aspectRatio: 'original' })).toBeNull();
    expect(cropRatioLabel({ aspectRatio: 1.5, targetWidth: 4032, targetHeight: 3024 })).toBe('4:3');
    expect(cropRatioLabel({ aspectRatio: 1, targetWidth: 1001, targetHeight: 1000 })).toBe('1001:1000');
  });

  it('opens the organise/crop modal only for profile avatar and profile cover', () => {
    expect(PROFILE_CROP_PRESETS).toEqual(['avatar', 'poster']);
    expect(isProfileCropPreset('avatar')).toBe(true);
    expect(isProfileCropPreset('poster')).toBe(true);
    for (const name of Object.keys(IMAGE_CROP_PRESETS) as (keyof typeof IMAGE_CROP_PRESETS)[]) {
      if (name === 'avatar' || name === 'poster') continue;
      expect(isProfileCropPreset(name), `${name} must not open the crop modal`).toBe(false);
    }
    // Custom preset objects never open the modal either.
    expect(isProfileCropPreset({ aspectRatio: 1, targetWidth: 100, targetHeight: 100 })).toBe(false);
  });
});
