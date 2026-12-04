import { describe, it, expect } from 'vitest';
import {
  SHORTS_FORMAT,
  SHORTS_PLAYBACK,
  SHORTS_UPLOAD,
  formatShortCount,
  formatShortDuration,
  planUploadParts,
  shortFitMediaClass,
  shortFitMode,
} from './shortsConfig';

describe('planUploadParts', () => {
  it('splits a file into contiguous, non-overlapping parts covering every byte', () => {
    const size = 25 * 1024 * 1024;
    const parts = planUploadParts(size, 8 * 1024 * 1024);
    expect(parts).toHaveLength(4);
    expect(parts[0]).toEqual({ partNumber: 1, start: 0, end: 8 * 1024 * 1024 });
    expect(parts[parts.length - 1].end).toBe(size);
    for (let i = 1; i < parts.length; i++) {
      expect(parts[i].start).toBe(parts[i - 1].end);
    }
  });

  it('produces a single part for a file smaller than one part', () => {
    const parts = planUploadParts(1024, 8 * 1024 * 1024);
    expect(parts).toEqual([{ partNumber: 1, start: 0, end: 1024 }]);
  });

  it('produces exactly one part when the size is an exact multiple, not a trailing empty one', () => {
    const parts = planUploadParts(16 * 1024 * 1024, 8 * 1024 * 1024);
    expect(parts).toHaveLength(2);
    expect(parts[1].end).toBe(16 * 1024 * 1024);
  });

  it('returns nothing for an empty or invalid size instead of looping', () => {
    expect(planUploadParts(0)).toEqual([]);
    expect(planUploadParts(-1)).toEqual([]);
    expect(planUploadParts(Number.NaN)).toEqual([]);
  });

  it('keeps the maximum-size upload within the server part ceiling', () => {
    const parts = planUploadParts(SHORTS_FORMAT.maxSourceBytes, SHORTS_UPLOAD.partBytes);
    expect(parts.length).toBeLessThanOrEqual(SHORTS_UPLOAD.maxParts);
  });
});

describe('shortFitMode', () => {
  it('keeps vertical Shorts whole inside the canvas (contain)', () => {
    expect(shortFitMode(1080, 1920)).toBe('contain'); // 9:16
    expect(shortFitMode(720, 1280)).toBe('contain');
    expect(shortFitMode(886, 1920)).toBe('contain'); // 9:19.5
  });

  it('contains landscape and square clips the same way', () => {
    expect(shortFitMode(1920, 1080)).toBe('contain');
    expect(shortFitMode(1080, 1080)).toBe('contain');
    expect(shortFitMode(1080, 1350)).toBe('contain'); // 4:5
  });

  it('still contains when dimensions are unknown', () => {
    expect(shortFitMode(null, null)).toBe('contain');
    expect(shortFitMode(0, 0)).toBe('contain');
  });
});

describe('shortFitMediaClass', () => {
  it('centres contain media without upscaling past natural size', () => {
    const cls = shortFitMediaClass('contain');
    expect(cls).toContain('object-contain');
    expect(cls).toContain('max-h-full');
    expect(cls).toContain('max-w-full');
    expect(cls).toContain('h-auto');
    expect(cls).toContain('w-auto');
    expect(cls).not.toContain('object-cover');
    expect(cls).not.toContain('inset-0');
  });

  it('keeps cover as a full-bleed fill when asked', () => {
    const cls = shortFitMediaClass('cover');
    expect(cls).toContain('object-cover');
    expect(cls).toContain('inset-0');
    expect(cls).not.toContain('object-contain');
  });
});

describe('formatShortDuration', () => {
  it('formats seconds as m:ss', () => {
    expect(formatShortDuration(42)).toBe('0:42');
    expect(formatShortDuration(60)).toBe('1:00');
    expect(formatShortDuration(185)).toBe('3:05');
    expect(formatShortDuration(9)).toBe('0:09');
  });

  it('treats missing or negative values as zero', () => {
    expect(formatShortDuration(null)).toBe('0:00');
    expect(formatShortDuration(undefined)).toBe('0:00');
    expect(formatShortDuration(-5)).toBe('0:00');
  });
});

describe('formatShortCount', () => {
  it('shows small numbers exactly', () => {
    expect(formatShortCount(0)).toBe('0');
    expect(formatShortCount(999)).toBe('999');
  });

  it('abbreviates thousands and millions', () => {
    expect(formatShortCount(1234)).toBe('1,2 mil');
    expect(formatShortCount(15400)).toBe('15 mil');
    expect(formatShortCount(2_400_000)).toBe('2,4M');
  });

  it('uses the English separator and suffix when asked', () => {
    expect(formatShortCount(1234, 'en')).toBe('1.2K');
    expect(formatShortCount(2_400_000, 'en')).toBe('2.4M');
  });

  it('never renders a negative count', () => {
    expect(formatShortCount(-10)).toBe('0');
    expect(formatShortCount(null)).toBe('0');
  });
});

describe('playback tuning invariants', () => {
  it('keeps the mounted window small enough that a long session cannot accumulate decoders', () => {
    // 2 neighbours each side => at most 5 live <video> elements, regardless of feed length.
    expect(SHORTS_PLAYBACK.mountWindow).toBeLessThanOrEqual(2);
    expect(SHORTS_PLAYBACK.preloadAhead).toBeLessThanOrEqual(SHORTS_PLAYBACK.mountWindow + 1);
  });

  it('never counts a view before a meaningful amount of playback', () => {
    expect(SHORTS_PLAYBACK.meaningfulViewMs).toBeGreaterThanOrEqual(2000);
  });

  it('batches telemetry rather than sending a request per second', () => {
    expect(SHORTS_PLAYBACK.flushIntervalMs).toBeGreaterThanOrEqual(5000);
  });

  it('sends a Short\'s telemetry once, as the viewer moves on — not every few seconds', () => {
    expect(SHORTS_PLAYBACK.flushIntervalMs).toBeGreaterThanOrEqual(30_000);
  });

  it('mints playback tokens a page ahead, within the Worker\'s 30 ids a request', () => {
    expect(SHORTS_PLAYBACK.tokenFillAhead).toBeGreaterThan(SHORTS_PLAYBACK.tokenWindow);
    expect(SHORTS_PLAYBACK.tokenWindow + SHORTS_PLAYBACK.tokenFillAhead + 1).toBeLessThanOrEqual(30);
  });

  it('bounds the session dedupe list handed to the feed', () => {
    expect(SHORTS_PLAYBACK.maxExcludeIds).toBeLessThanOrEqual(200);
  });
});

describe('format limits', () => {
  it('only accepts container formats the server can actually parse', () => {
    // WebM is excluded on purpose: the Worker has no EBML parser, so it could not verify
    // duration or dimensions, and accepting an unverifiable file defeats validation.
    expect([...SHORTS_FORMAT.acceptedMimeTypes]).toEqual(['video/mp4', 'video/quicktime']);
    expect(SHORTS_FORMAT.acceptAttribute).not.toContain('webm');
  });

  it('caps the source at 100 MB', () => {
    expect(SHORTS_FORMAT.maxSourceBytes).toBe(100 * 1024 * 1024);
  });
});
