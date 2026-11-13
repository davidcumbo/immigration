// @vitest-environment jsdom
/**
 * Shorts — starting playback, and the element pool behind it.
 *
 * The bug these pin down: with sound on, every swipe landed on a frozen frame and a play
 * button. iOS grants audible playback per media element and only inside a tap, the feed
 * built a new element per card, and any rejected `play()` was shown as "paused".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acquireShortVideo,
  nextCardPreload,
  openingSecondBuffered,
  releaseShortVideo,
  setActiveShortVideo,
  startShortPlayback,
  unlockShortVideoSound,
} from './shortsVideoPool';

const refusal = () => Object.assign(new Error('not allowed'), { name: 'NotAllowedError' });
const aborted = () => Object.assign(new Error('interrupted by a new load'), { name: 'AbortError' });

/** A stand-in for a <video> under a given autoplay policy. */
function fakeVideo(policy: (muted: boolean) => Error | null) {
  const video = {
    muted: true,
    calls: [] as boolean[],
    play() {
      video.calls.push(video.muted);
      const error = policy(video.muted);
      return error ? Promise.reject(error) : Promise.resolve();
    },
  };
  return video;
}

describe('startShortPlayback', () => {
  it('plays with sound when the browser allows it', async () => {
    const video = fakeVideo(() => null);
    await expect(startShortPlayback(video, true)).resolves.toBe('playing');
    expect(video.muted).toBe(false);
  });

  it('falls back to MUTED playback when sound is refused, instead of not playing', async () => {
    // The iOS case: an element that was never unlocked by a tap.
    const video = fakeVideo((muted) => (muted ? null : refusal()));
    await expect(startShortPlayback(video, true)).resolves.toBe('playing-muted');
    expect(video.muted).toBe(true);
    expect(video.calls).toEqual([false, true]);
  });

  it('reports blocked only when even muted playback is refused', async () => {
    const video = fakeVideo(() => refusal());
    await expect(startShortPlayback(video, true)).resolves.toBe('blocked');
    await expect(startShortPlayback(video, false)).resolves.toBe('blocked');
  });

  it('does NOT treat an interrupted play() as "the viewer must tap"', async () => {
    // A newer load or pause overtook this call. Showing a play button for that is how a
    // stale promise used to freeze a feed that was about to play.
    const video = fakeVideo(() => aborted());
    await expect(startShortPlayback(video, true)).resolves.toBe('interrupted');
    // And it must not have retried muted: nothing was refused.
    expect(video.calls).toEqual([false]);
  });

  it('starts muted when the feed is muted, without ever trying sound', async () => {
    const video = fakeVideo(() => null);
    await expect(startShortPlayback(video, false)).resolves.toBe('playing');
    expect(video.calls).toEqual([true]);
  });
});

describe('the element pool', () => {
  let play: ReturnType<typeof vi.fn>;
  let load: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    play = vi.fn(() => Promise.resolve());
    load = vi.fn();
    // jsdom implements none of these.
    HTMLMediaElement.prototype.play = play as unknown as HTMLMediaElement['play'];
    HTMLMediaElement.prototype.pause = vi.fn();
    HTMLMediaElement.prototype.load = load as unknown as HTMLMediaElement['load'];
  });
  afterEach(() => vi.restoreAllMocks());

  it('reuses a released element rather than creating a new one per card', () => {
    const first = acquireShortVideo();
    releaseShortVideo(first);
    const second = acquireShortVideo();
    // The same element — which is what carries the sound permission to the next Short.
    expect(second).toBe(first);
    releaseShortVideo(second);
  });

  it('hands back a clean element: no source, muted, detached', () => {
    const video = acquireShortVideo();
    document.body.appendChild(video);
    video.src = '/shorts-media/x/video.mp4?exp=1&sig=a';
    video.muted = false;
    video.style.opacity = '1';
    releaseShortVideo(video);
    expect(video.hasAttribute('src')).toBe(false);
    expect(video.muted).toBe(true);
    expect(video.isConnected).toBe(false);
    expect(video.getAttribute('style')).toBeNull();
    // Re-running resource selection is what actually aborts the download in flight.
    expect(load).toHaveBeenCalled();
  });

  it('plays inline — never the iOS fullscreen player', () => {
    const video = acquireShortVideo();
    expect(video.playsInline).toBe(true);
    expect(video.hasAttribute('playsinline')).toBe(true);
    releaseShortVideo(video);
  });

  it('unlocks every element inside the tap, including ones not yet on a card', () => {
    const active = acquireShortVideo();
    const next = acquireShortVideo();
    setActiveShortVideo(active);
    Object.defineProperty(active, 'paused', { value: false, configurable: true });
    play.mockClear();
    load.mockClear();

    unlockShortVideoSound();

    expect(active.muted).toBe(false);
    // The playing card and the one waiting behind it were both played in the gesture…
    expect(play.mock.instances).toContain(active);
    expect(play.mock.instances).toContain(next);
    // …and a spare was created and loaded, so the swipe after next is covered too.
    expect(load).toHaveBeenCalled();
    releaseShortVideo(active);
    releaseShortVideo(next);
  });

  it('activates the pool on a MUTED play tap too, without touching the sound', () => {
    // iOS Low Power Mode refuses every fresh element until a tap has touched it; a muted
    // feed used to need one tap per Short because only the unmuted tap reached the pool.
    const active = acquireShortVideo();
    const next = acquireShortVideo();
    setActiveShortVideo(active);
    Object.defineProperty(active, 'paused', { value: false, configurable: true });
    play.mockClear();
    load.mockClear();

    unlockShortVideoSound({ muted: true });

    // The waiting element and the spares were activated inside the gesture…
    expect(play.mock.instances).toContain(next);
    expect(load).toHaveBeenCalled();
    // …and the playing one keeps the sound exactly as the viewer has it.
    expect(active.muted).toBe(true);
    expect(play.mock.instances).not.toContain(active);
    releaseShortVideo(active);
    releaseShortVideo(next);
  });

  it('does not restart a clip the viewer paused just because they turned sound on', () => {
    const active = acquireShortVideo();
    setActiveShortVideo(active);
    Object.defineProperty(active, 'paused', { value: true, configurable: true });
    play.mockClear();
    unlockShortVideoSound();
    expect(active.muted).toBe(false);
    expect(play.mock.instances).not.toContain(active);
    releaseShortVideo(active);
  });
});

describe('nextCardPreload', () => {
  it('fetches nothing ahead for a viewer who asked for reduced data', () => {
    expect(nextCardPreload({ saveData: true, effectiveType: '4g', downlink: 50 })).toBe('none');
  });

  it('buffers the next card\'s opening seconds before the viewer arrives', () => {
    expect(nextCardPreload({ effectiveType: '4g', downlink: 12 })).toBe('auto');
    expect(nextCardPreload({ effectiveType: '4g', downlink: 1.5 })).toBe('auto');
    // Desktop and Safari often report no connection information at all.
    expect(nextCardPreload(undefined)).toBe('auto');
  });

  it('buffers the first second on 2G/3G, and nothing when data saver is on', () => {
    expect(nextCardPreload({ effectiveType: '3g', downlink: 1.2 })).toBe('opening');
    expect(nextCardPreload({ effectiveType: '2g', downlink: 0.4 })).toBe('opening');
    expect(nextCardPreload({ effectiveType: 'slow-2g' })).toBe('opening');
    expect(nextCardPreload({ effectiveType: '4g', downlink: 0.4 })).toBe('opening');
    expect(nextCardPreload({ effectiveType: '4g', rtt: 1600 })).toBe('opening');
    expect(nextCardPreload({ effectiveType: '4g', downlink: 10, rtt: 1600 })).toBe('auto');
    expect(nextCardPreload({ effectiveType: '4g', downlink: 12 }, true)).toBe('none');
    expect(nextCardPreload({ saveData: false })).toBe('auto');
  });

  it('stops the 2G/3G buffer once the first second is in hand', () => {
    const ranges = (end: number) => ({ length: 1, end: () => end });
    expect(openingSecondBuffered(ranges(0.4), 12)).toBe(false);
    expect(openingSecondBuffered(ranges(1), 12)).toBe(true);
    expect(openingSecondBuffered(ranges(0.6), 0.6)).toBe(true);
    expect(openingSecondBuffered({ length: 0, end: () => 0 }, 8)).toBe(false);
  });
});
