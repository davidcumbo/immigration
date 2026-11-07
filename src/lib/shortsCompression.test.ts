/**
 * Shorts — the compression policy.
 *
 * `planCompression` is the whole decision of what happens to a picked video. The cases are
 * the real files found in the catalogue when it was audited: 15 Mbps 1080p camera clips of
 * 70 MB, already-light forwards from a chat app, HEVC from newer phones.
 */
import { describe, expect, it } from 'vitest';
import { SHORTS_DELIVERY } from './shortsConfig';
import { planCompression } from './shortsCompression';

describe('planCompression', () => {
  it('re-encodes a 1080p camera clip down to 720p', () => {
    const plan = planCompression({ width: 1080, height: 1920, codec: 'avc', averageBitrate: 15_000_000, frameRate: 30 });
    expect(plan).toMatchObject({ mode: 'transcode', width: 720, height: 1280, frameRate: null });
    expect(plan.videoBitrate).toBe(SHORTS_DELIVERY.videoBitrate);
  });

  it('keeps a landscape clip landscape inside the same box', () => {
    const plan = planCompression({ width: 1920, height: 1080, codec: 'avc', averageBitrate: 8_000_000, frameRate: 30 });
    expect(plan).toMatchObject({ mode: 'transcode', width: 1280, height: 720 });
  });

  it('re-encodes a 720p clip whose only problem is its bitrate, without resizing it', () => {
    const plan = planCompression({ width: 720, height: 1280, codec: 'avc', averageBitrate: 6_100_000, frameRate: 30 });
    expect(plan).toMatchObject({ mode: 'transcode', width: 720, height: 1280 });
  });

  it('only repackages a clip that is already light — no second lossy pass', () => {
    const plan = planCompression({ width: 720, height: 1280, codec: 'avc', averageBitrate: 1_600_000, frameRate: 30 });
    expect(plan.mode).toBe('repackage');
  });

  it('never upscales a small clip', () => {
    const plan = planCompression({ width: 360, height: 640, codec: 'avc', averageBitrate: 520_000, frameRate: 30 });
    expect(plan).toMatchObject({ mode: 'repackage', width: 360, height: 640 });
  });

  it('re-encodes anything that is not H.264, however small', () => {
    const plan = planCompression({ width: 720, height: 1280, codec: 'hevc', averageBitrate: 900_000, frameRate: 30 });
    expect(plan.mode).toBe('transcode');
  });

  it('caps 60 fps at 30', () => {
    const plan = planCompression({ width: 720, height: 1280, codec: 'avc', averageBitrate: 1_500_000, frameRate: 60 });
    expect(plan).toMatchObject({ mode: 'transcode', frameRate: SHORTS_DELIVERY.maxFrameRate });
  });

  it('treats an unmeasurable bitrate as too high rather than as fine', () => {
    const plan = planCompression({ width: 720, height: 1280, codec: 'avc', averageBitrate: 0, frameRate: 30 });
    expect(plan.mode).toBe('transcode');
  });

  it('gives a smaller frame fewer bits, but never below the floor', () => {
    const small = planCompression({ width: 540, height: 960, codec: 'hevc', averageBitrate: 5_000_000, frameRate: 30 });
    expect(small.videoBitrate).toBeLessThan(SHORTS_DELIVERY.videoBitrate);
    expect(small.videoBitrate).toBeGreaterThan(SHORTS_DELIVERY.videoBitrate / 2);
    const tiny = planCompression({ width: 160, height: 284, codec: 'hevc', averageBitrate: 5_000_000, frameRate: 30 });
    expect(tiny.videoBitrate).toBe(SHORTS_DELIVERY.minVideoBitrate);
  });

  it('always produces even dimensions, which H.264 requires', () => {
    const plan = planCompression({ width: 1079, height: 1919, codec: 'avc', averageBitrate: 9_000_000, frameRate: 30 });
    expect(plan.width % 2).toBe(0);
    expect(plan.height % 2).toBe(0);
  });

  it('stays inside what the server accepts, so an honest upload is never refused', () => {
    // The Worker's ceilings (worker/shorts.ts SHORTS_DELIVERY_PROFILE): 3.5 Mbps average,
    // 736 x 1296. Audio adds roughly 128 kbps on top of the video target.
    for (const source of [
      { width: 1080, height: 1920 }, { width: 2160, height: 3840 }, { width: 1920, height: 1080 },
      { width: 1440, height: 1440 }, { width: 720, height: 1280 },
    ]) {
      const plan = planCompression({ ...source, codec: 'avc', averageBitrate: 20_000_000, frameRate: 60 });
      expect(Math.min(plan.width, plan.height)).toBeLessThanOrEqual(736);
      expect(Math.max(plan.width, plan.height)).toBeLessThanOrEqual(1296);
      expect(plan.videoBitrate + 192_000).toBeLessThan(3_500_000);
    }
    expect(SHORTS_DELIVERY.passthroughMaxBitrate + 192_000).toBeLessThan(3_500_000);
  });
});

describe('planCompression with a byte budget — the size is what decides', () => {
  const MB = 1024 * 1024;
  const camera = { width: 1080, height: 1920, codec: 'avc', averageBitrate: 15_000_000, frameRate: 30, hasAudio: true };
  const bytesFor = (plan: { videoBitrate: number }, seconds: number) => ((plan.videoBitrate + 128_000) / 8) * seconds;

  it('leaves a short clip at full 720p quality: the budget is not the constraint', () => {
    const plan = planCompression({ ...camera, durationSeconds: 30 }, { maxBytes: 50 * MB });
    expect(plan).toMatchObject({ mode: 'transcode', width: 720, height: 1280, fits: true });
    expect(plan.videoBitrate).toBe(SHORTS_DELIVERY.videoBitrate);
  });

  it('steps the picture down as the video gets longer, so it still fits', () => {
    const threeMin = planCompression({ ...camera, durationSeconds: 180 }, { maxBytes: 50 * MB });
    const tenMin = planCompression({ ...camera, durationSeconds: 600 }, { maxBytes: 50 * MB });
    const thirtyMin = planCompression({ ...camera, durationSeconds: 1800 }, { maxBytes: 50 * MB });
    expect(threeMin.height).toBe(1280);
    expect(tenMin.height).toBeLessThan(threeMin.height);
    expect(thirtyMin.height).toBeLessThanOrEqual(tenMin.height);
    // And every one of them lands inside the budget it was given.
    expect(bytesFor(threeMin, 180)).toBeLessThanOrEqual(50 * MB);
    expect(bytesFor(tenMin, 600)).toBeLessThanOrEqual(50 * MB);
    for (const plan of [threeMin, tenMin]) expect(plan.fits).toBe(true);
  });

  it('says so when a video is too long to fit at any acceptable quality', () => {
    const plan = planCompression({ ...camera, durationSeconds: 1800 }, { maxBytes: 20 * MB });
    expect(plan.fits).toBe(false);
  });

  it('re-encodes an already-light clip when the budget needs it lighter still', () => {
    // 1.5 Mbps is fine on its own, but ten minutes of it is 112 MB.
    const plan = planCompression(
      { width: 720, height: 1280, codec: 'avc', averageBitrate: 1_500_000, frameRate: 30, durationSeconds: 600, hasAudio: true },
      { maxBytes: 50 * MB },
    );
    expect(plan.mode).toBe('transcode');
  });

  it('only repackages a clip that already fits its budget', () => {
    const plan = planCompression(
      { width: 720, height: 1280, codec: 'avc', averageBitrate: 1_500_000, frameRate: 30, durationSeconds: 60, hasAudio: true },
      { maxBytes: 50 * MB },
    );
    expect(plan).toMatchObject({ mode: 'repackage', fits: true });
  });

  it('never upscales, whatever the budget allows', () => {
    const plan = planCompression(
      { width: 360, height: 640, codec: 'hevc', averageBitrate: 900_000, frameRate: 30, durationSeconds: 20, hasAudio: true },
      { maxBytes: 50 * MB },
    );
    expect(plan).toMatchObject({ width: 360, height: 640 });
  });
});
