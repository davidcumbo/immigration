// @vitest-environment jsdom
/**
 * Shorts — the player, against the failures seen on a real phone:
 *   - a black card with a spinner and nothing behind it,
 *   - a frozen frame with a play button on every swipe while sound was on,
 *   - "could not play this video" with no way to try again.
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShortFeedItem } from '../../lib/shortsClient';

const mocks = vi.hoisted(() => ({
  classify: vi.fn(async () => 'transient' as 'transient' | 'missing' | 'expired'),
  engagement: vi.fn(async () => undefined),
  exit: vi.fn(),
  unlock: vi.fn(),
}));
vi.mock('../../lib/shortsClient', () => ({
  classifyShortMediaFailure: mocks.classify,
  recordShortEngagement: mocks.engagement,
  recordShortEngagementOnExit: mocks.exit,
  shortMediaUrl: (id: string, path: string | null, token: { sig: string } | undefined) =>
    path && token ? `/shorts-media/${id}/${path}?sig=${token.sig}` : null,
}));
// The real pool, with the unlock call observed: which tap reaches it is what A11 is about.
vi.mock('../../lib/shortsVideoPool', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/shortsVideoPool')>();
  return {
    ...actual,
    unlockShortVideoSound: (...args: Parameters<typeof actual.unlockShortVideoSound>) => {
      mocks.unlock(...args);
      return actual.unlockShortVideoSound(...args);
    },
  };
});

import { SHORTS_PLAYBACK } from '../../lib/shortsConfig';
import { SHORT_PLAYBACK_RETRY_DELAYS_MS } from '../../lib/shortsVideoPool';
import { ShortPlayer, resetPlaybackErrorBudgetForTests } from './ShortPlayer';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const short = {
  id: 'short-1', caption: 'Como é viver em Portugal', page_name: 'Página',
  video_path: 'video.mp4', poster_path: 'poster.jpg', master_manifest_path: null,
  width: 720, height: 1280, playback_type: 'mp4',
} as unknown as ShortFeedItem;
const token = { exp: 9_999_999_999, sig: 'a', usableUntilMs: 9_999_999_999_000 };

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
/** What `play()` does for a given muted state; swapped per test. */
let policy: (muted: boolean) => Error | null;

// The Short's own props (a sponsored `clip` has its own helper below).
type Props = Partial<Extract<React.ComponentProps<typeof ShortPlayer>, { short: ShortFeedItem }>>;
async function render(props: Props = {}) {
  await act(async () => {
    root.render(React.createElement(ShortPlayer, {
      short, token, isActive: true, isNear: true, isNext: false, muted: true, surface: 'for_you', ...props,
    } as React.ComponentProps<typeof ShortPlayer>));
  });
}
const video = () => host.querySelector('video');
const fire = async (type: string) => { await act(async () => { video()!.dispatchEvent(new Event(type)); }); };

beforeEach(() => {
  vi.useFakeTimers();
  mocks.classify.mockClear();
  mocks.classify.mockResolvedValue('transient');
  mocks.unlock.mockClear();
  resetPlaybackErrorBudgetForTests();
  policy = () => null;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    const error = policy(this.muted);
    return error ? Promise.reject(error) : Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = vi.fn();
  HTMLMediaElement.prototype.load = vi.fn();
  localStorage.removeItem('himmih-data-saver');
  localStorage.removeItem('himmih-data-auto');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('ShortPlayer', () => {
  it('keeps the next video unmounted on a data-saving connection until it becomes active', async () => {
    vi.stubGlobal('navigator', Object.create(navigator, { connection: { value: { saveData: true } } }));
    try {
      await render({ isActive: false, isNext: true });
      expect(video()).toBeNull();
      await render({ isActive: true, isNext: false });
      expect(video()).not.toBeNull();
    } finally { vi.unstubAllGlobals(); }
  });
  it('buffers one second of the next Short on 3G, then stops fetching', async () => {
    // Automatic data management would treat 3G as saver-on (no next card). Turn it off so
    // this asserts the opening-second buffer path itself.
    localStorage.setItem('himmih-data-auto', 'false');
    vi.stubGlobal('navigator', Object.create(navigator, { connection: { value: { effectiveType: '3g', downlink: 1 } } }));
    try {
      await render({ isActive: false, isNext: true });
      const el = video()!;
      expect(el.preload).toBe('auto');
      Object.defineProperty(el, 'buffered', { configurable: true, value: { length: 1, end: () => 1 } });
      Object.defineProperty(el, 'duration', { configurable: true, value: 12 });
      await fire('progress');
      expect(el.preload).toBe('none');
    } finally { vi.unstubAllGlobals(); }
  });

  it('does not autoplay while data saver is on, and a tap still starts it', async () => {
    // Member switch only applies when automatic management is off.
    localStorage.setItem('himmih-data-auto', 'false');
    localStorage.setItem('himmih-data-saver', 'true');
    const play = vi.fn(() => Promise.resolve());
    HTMLMediaElement.prototype.play = play;
    await render();
    expect(play).not.toHaveBeenCalled();
    expect(host.querySelector('[aria-label="Reproduzir"]')).not.toBeNull();
    await act(async () => { host.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(play).toHaveBeenCalled();
  });

  it('does not cover the opening frame with a processing ring', async () => {
    await render();
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    expect(host.querySelector('.animate-spin')).toBeNull();
    // The still image is what waits; the video fades in over it when a frame exists.
    expect(host.querySelector('img')?.getAttribute('src')).toContain('poster.jpg');
  });

  it('paints the poster immediately, under the video, so a swipe never lands on black', async () => {
    await render();
    const poster = host.querySelector('img');
    expect(poster?.getAttribute('src')).toContain('poster.jpg');
    // The video is there but invisible until it actually has a frame to show.
    expect(video()!.style.opacity).toBe('0');
    await fire('loadeddata');
    expect(video()!.style.opacity).toBe('1');
    // And the poster is still underneath it.
    expect(host.querySelector('img')).not.toBeNull();
  });

  it('width-first contain keeps sides flush and real height with a reflective wash', async () => {
    await render();
    const wash = host.querySelector('[data-testid="short-reflect-wash"]')!;
    const sharpPoster = Array.from(host.querySelectorAll('img')).find((img) => img.className.includes('object-contain'))!;
    expect(wash.className).toContain('object-cover');
    expect(wash.className).toContain('blur-2xl');
    expect(video()!.className).toContain('object-contain');
    expect(video()!.className).toContain('w-full');
    expect(video()!.className).toContain('h-auto');
    expect(video()!.className).toContain('-translate-y-1/2');
    expect(video()!.className).not.toContain('object-cover');
    expect(sharpPoster.className).toContain('object-contain');
    expect(sharpPoster.className).toContain('w-full');
    expect(sharpPoster.className).toContain('h-auto');
    expect(sharpPoster.className).toContain('absolute');
    expect(sharpPoster.className).not.toContain('relative');
  });

  it('sets src on the element itself, so a failed request is reported to the player', async () => {
    await render();
    expect(video()!.getAttribute('src')).toContain('/shorts-media/short-1/video.mp4');
    expect(host.querySelector('source')).toBeNull();
  });

  it('gives a <video> to the active card and the next one only', async () => {
    await render({ isActive: false, isNext: false });
    expect(video()).toBeNull();
    expect(host.querySelector('img')).not.toBeNull();
    await render({ isActive: false, isNext: true });
    expect(video()).not.toBeNull();
  });

  it('plays muted with a "tap for sound" hint when the browser refuses sound', async () => {
    policy = (muted) => (muted ? null : Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    await render({ muted: false });
    expect(video()!.muted).toBe(true);
    expect(host.textContent).toContain('Toca para ativar o som');
    // Not the frozen frame with a play button this used to leave behind.
    expect(host.querySelector('[aria-label="Reproduzir"]')).toBeNull();
    expect(host.querySelector('[aria-label="Pausar"]')).not.toBeNull();
  });

  it('turns sound on from the hint, inside the tap', async () => {
    policy = (muted) => (muted ? null : Object.assign(new Error('x'), { name: 'NotAllowedError' }));
    await render({ muted: false });
    const hint = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('Toca para ativar'))!;
    await act(async () => { hint.click(); });
    expect(video()!.muted).toBe(false);
    expect(host.textContent).not.toContain('Toca para ativar o som');
  });

  it('retries a failed clip on its own before saying anything', async () => {
    await render();
    await fire('error');
    expect(mocks.classify).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain('Não foi possível reproduzir');
    const loads = (HTMLMediaElement.prototype.load as ReturnType<typeof vi.fn>).mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    // Reloaded, still no error message.
    expect((HTMLMediaElement.prototype.load as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(loads);
    expect(host.textContent).not.toContain('Não foi possível reproduzir');
  });

  it('after the retries run out, shows the message WITH a retry button', async () => {
    await render();
    for (let attempt = 0; attempt < 4; attempt++) {
      await fire('error');
      await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    }
    expect(host.textContent).toContain('Não foi possível reproduzir este vídeo.');
    const retry = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Tentar novamente')!;
    expect(retry).toBeTruthy();
    await act(async () => { retry.click(); });
    // A fresh element, a fresh attempt, and the message is gone.
    expect(host.textContent).not.toContain('Não foi possível reproduzir');
    expect(video()).not.toBeNull();
  });

  it('asks the feed for a new token when the media answers "expired"', async () => {
    mocks.classify.mockResolvedValue('expired');
    const onPlaybackError = vi.fn();
    await render({ onPlaybackError });
    await fire('error');
    expect(onPlaybackError).toHaveBeenCalledWith('short-1');
    expect(host.textContent).not.toContain('já não está disponível');
  });

  it('says a deleted video is gone, and does not offer to retry it', async () => {
    mocks.classify.mockResolvedValue('missing');
    await render();
    await fire('error');
    expect(host.textContent).toContain('Este vídeo já não está disponível.');
    expect(Array.from(host.querySelectorAll('button')).some((b) => b.textContent === 'Tentar novamente')).toBe(false);
  });

  it('treats a clip that stops making progress as a failure, and reloads it', async () => {
    await render();
    await fire('playing');
    expect(mocks.classify).not.toHaveBeenCalled();
    // No timeupdate and no bytes for longer than the stall window.
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(mocks.classify).toHaveBeenCalled();
  });

  it('does not mistake a slow download for a stall', async () => {
    await render();
    await fire('playing');
    for (let second = 0; second < 20; second++) {
      await fire('progress'); // bytes are still arriving
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    }
    expect(mocks.classify).not.toHaveBeenCalled();
  });

  /** The events a card sent when it left, flattened across the batches. */
  const sentEvents = () => mocks.engagement.mock.calls.flatMap((call) => (call as unknown as [string, Array<Record<string, unknown>>])[1]);

  describe('the token watchdog (A6): an active card is never black for long without a verdict', () => {
    const tick = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

    it('tells the feed at 6 s and again at 12 s while there is no token and no verdict', async () => {
      const onTokenStall = vi.fn();
      await render({ token: undefined, onTokenStall });
      // The state the owner photographed: no poster, no element, no message.
      expect(video()).toBeNull();
      expect(host.querySelector('img')).toBeNull();
      await tick(SHORTS_PLAYBACK.tokenStallMs - 1);
      expect(onTokenStall).not.toHaveBeenCalled();
      await tick(1);
      expect(onTokenStall).toHaveBeenCalledTimes(1);
      expect(onTokenStall).toHaveBeenCalledWith('short-1');
      await tick(SHORTS_PLAYBACK.tokenStallMs);
      expect(onTokenStall).toHaveBeenCalledTimes(2);
    });

    it('stops the moment a token arrives, and the clip plays', async () => {
      const onTokenStall = vi.fn();
      await render({ token: undefined, onTokenStall });
      await tick(SHORTS_PLAYBACK.tokenStallMs);
      expect(onTokenStall).toHaveBeenCalledTimes(1);
      await render({ token, onTokenStall });
      expect(video()).not.toBeNull();
      await tick(SHORTS_PLAYBACK.tokenStallMs * 3);
      expect(onTokenStall).toHaveBeenCalledTimes(1);
    });

    it('wears the failed overlay and its button once the feed declares the card stalled', async () => {
      const onTokenStall = vi.fn();
      const onRetryToken = vi.fn();
      await render({ token: undefined, tokenStalled: true, onTokenStall, onRetryToken });
      expect(host.textContent).toContain('Não foi possível carregar este vídeo.');
      // Never the final sentence: nothing was decided about this Short.
      expect(host.textContent).not.toContain('já não está disponível');
      const retry = Array.from(host.querySelectorAll('button')).find((b) => b.textContent === 'Tentar novamente')!;
      await act(async () => { retry.click(); });
      expect(onRetryToken).toHaveBeenCalledTimes(1);
      // A verdict is on screen: the watchdog has nothing left to report.
      await tick(SHORTS_PLAYBACK.tokenStallMs * 2);
      expect(onTokenStall).not.toHaveBeenCalled();
    });

    it('is quiet for a verdict the feed already gave, a card not yet reached, and a sponsored clip', async () => {
      const onTokenStall = vi.fn();
      await render({ token: undefined, tokenRefused: true, onTokenStall });
      await tick(SHORTS_PLAYBACK.tokenStallMs * 2);
      await render({ token: undefined, tokenFailed: true, onTokenStall });
      await tick(SHORTS_PLAYBACK.tokenStallMs * 2);
      await render({ token: undefined, isActive: false, isNext: true, onTokenStall });
      await tick(SHORTS_PLAYBACK.tokenStallMs * 2);
      await act(async () => {
        root.render(React.createElement(ShortPlayer, {
          clip: { url: '/media/ads/acc/clip.mp4', poster: '/media/ads/acc/poster.jpg', width: 720, height: 1280, label: 'x' },
          isActive: true, isNear: true, isNext: false, muted: true, surface: 'for_you', onTokenStall,
        } as React.ComponentProps<typeof ShortPlayer>));
      });
      await tick(SHORTS_PLAYBACK.tokenStallMs * 2);
      expect(onTokenStall).not.toHaveBeenCalled();
    });

    it('pauses while the page is hidden, where nothing is expected to load', async () => {
      const onTokenStall = vi.fn();
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      await render({ token: undefined, onTokenStall });
      await tick(SHORTS_PLAYBACK.tokenStallMs * 3);
      expect(onTokenStall).not.toHaveBeenCalled();
      hidden.mockReturnValue(false);
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      await tick(SHORTS_PLAYBACK.tokenStallMs);
      expect(onTokenStall).toHaveBeenCalledTimes(1);
      hidden.mockRestore();
    });
  });

  describe('recovery with a probe that never answers (A5)', () => {
    it('still reloads on the retry schedule, and still ends in the message with the button', async () => {
      mocks.classify.mockImplementation(() => new Promise(() => undefined));
      await render();
      const loads = () => (HTMLMediaElement.prototype.load as ReturnType<typeof vi.fn>).mock.calls.length;
      const before = loads();
      await fire('error');
      await act(async () => { await vi.advanceTimersByTimeAsync(SHORTS_PLAYBACK.recoveryProbeCeilingMs - 1); });
      expect(loads()).toBe(before);
      // The ceiling releases the lock and the first automatic reload follows.
      await act(async () => { await vi.advanceTimersByTimeAsync(1 + 400); });
      expect(loads()).toBeGreaterThan(before);
      expect(host.textContent).not.toContain('Não foi possível reproduzir');
      for (let attempt = 0; attempt < 3; attempt++) {
        await fire('error');
        await act(async () => { await vi.advanceTimersByTimeAsync(SHORTS_PLAYBACK.recoveryProbeCeilingMs + 5000); });
      }
      expect(host.textContent).toContain('Não foi possível reproduzir este vídeo.');
      expect(Array.from(host.querySelectorAll('button')).some((b) => b.textContent === 'Tentar novamente')).toBe(true);
    });

    // A dead socket can take minutes to fail. Meanwhile the viewer swiped away and back: the
    // element the probe was about went back to the pool, and the card plays through another.
    const loads = () => (HTMLMediaElement.prototype.load as ReturnType<typeof vi.fn>).mock.calls.length;
    async function errorThenSwipeAwayAndBack() {
      let answer: (verdict: 'transient' | 'missing') => void = () => undefined;
      mocks.classify.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
      await render();
      await fire('error');
      await render({ isActive: false, isNext: false });
      expect(video()).toBeNull();
      await render({ isActive: true });
      await fire('playing');
      return (verdict: 'transient' | 'missing') => act(async () => { answer(verdict); });
    }

    it('a probe that answers after its element was handed back does not restart the clip being watched', async () => {
      const answerLate = await errorThenSwipeAwayAndBack();
      const before = loads();
      await answerLate('transient');
      await act(async () => { await vi.advanceTimersByTimeAsync(SHORT_PLAYBACK_RETRY_DELAYS_MS[0] + 100); });
      expect(loads()).toBe(before);
      expect(video()).not.toBeNull();
    });

    it('nor condemns the card on the old element\'s evidence', async () => {
      const answerLate = await errorThenSwipeAwayAndBack();
      await answerLate('missing');
      expect(host.textContent).not.toContain('já não está disponível');
      expect(video()).not.toBeNull();
    });

    it('nor cancels the ceiling of the recovery the new element is in', async () => {
      let first: (verdict: 'transient') => void = () => undefined;
      mocks.classify
        .mockImplementationOnce(() => new Promise((resolve) => { first = resolve; }))
        .mockImplementationOnce(() => new Promise(() => undefined));
      await render();
      await fire('error');
      await render({ isActive: false, isNext: false });
      await render({ isActive: true });
      // The new element fails too, and its probe never answers: only its ceiling can move on.
      await fire('error');
      await act(async () => { first('transient'); });
      const before = loads();
      await act(async () => { await vi.advanceTimersByTimeAsync(SHORTS_PLAYBACK.recoveryProbeCeilingMs - 100); });
      // Nothing yet: the old answer did not stand in for the new probe.
      expect(loads()).toBe(before);
      await act(async () => { await vi.advanceTimersByTimeAsync(100 + SHORT_PLAYBACK_RETRY_DELAYS_MS[1] + 100); });
      expect(loads()).toBeGreaterThan(before);
    });
  });

  describe('playback_error telemetry (A10)', () => {
    it('reports why a starved card could not play, once per reason, with the card\'s own batch', async () => {
      mocks.engagement.mockClear();
      await render({ token: undefined, onTokenStall: vi.fn() });
      await act(async () => { await vi.advanceTimersByTimeAsync(SHORTS_PLAYBACK.tokenStallMs * 2 + 100); });
      // Two watchdog periods, and not one request of its own.
      expect(mocks.engagement).not.toHaveBeenCalled();
      act(() => root.unmount());
      root = createRoot(host);
      const events = sentEvents();
      expect(events.filter((event) => event.type === 'playback_error')).toEqual([{ type: 'playback_error', reason: 'no_token' }]);
      expect(events[0]).toEqual({ type: 'impression' });
    });

    it('names the feed\'s verdict, and the reason the probe found', async () => {
      mocks.engagement.mockClear();
      await render({ token: undefined, tokenRefused: true });
      act(() => root.unmount());
      root = createRoot(host);
      expect(sentEvents()).toContainEqual({ type: 'playback_error', reason: 'refused' });
      mocks.engagement.mockClear();
      mocks.classify.mockResolvedValue('missing');
      await render();
      await fire('error');
      act(() => root.unmount());
      root = createRoot(host);
      expect(sentEvents()).toContainEqual({ type: 'playback_error', reason: 'missing' });
    });

    it('reports a (Short, reason) once per session, however often its card is built again', async () => {
      mocks.engagement.mockClear();
      // A card is torn down when it leaves the viewer's neighbourhood and built afresh on the
      // way back; the same Short refused the same way is one fact, not one per visit.
      for (let visit = 0; visit < 3; visit++) {
        await render({ token: undefined, tokenRefused: true });
        act(() => root.unmount());
        root = createRoot(host);
      }
      expect(sentEvents().filter((event) => event.type === 'playback_error')).toEqual([{ type: 'playback_error', reason: 'refused' }]);
      // Every visit still counted as an impression: only the errors are de-duplicated.
      expect(sentEvents().filter((event) => event.type === 'impression')).toHaveLength(3);
    });

    it('sends no more than the session budget, across every card', async () => {
      mocks.engagement.mockClear();
      for (let n = 0; n <= SHORTS_PLAYBACK.maxPlaybackErrorsPerSession; n++) {
        await act(async () => {
          root.render(React.createElement(ShortPlayer, {
            short: { ...short, id: `short-${n}` }, token: undefined, tokenRefused: true,
            isActive: true, isNear: true, isNext: false, muted: true, surface: 'for_you',
          } as React.ComponentProps<typeof ShortPlayer>));
        });
        act(() => root.unmount());
        root = createRoot(host);
      }
      const errors = sentEvents().filter((event) => event.type === 'playback_error');
      expect(errors).toHaveLength(SHORTS_PLAYBACK.maxPlaybackErrorsPerSession);
      // Every card still sent its impression: the cap is on the errors alone.
      expect(mocks.engagement).toHaveBeenCalledTimes(SHORTS_PLAYBACK.maxPlaybackErrorsPerSession + 1);
    });
  });

  describe('the play tap (A11)', () => {
    it('activates the pool on every play tap, muted or not', async () => {
      // Low Power Mode: even muted playback is refused until a tap touches the element.
      policy = () => Object.assign(new Error('x'), { name: 'NotAllowedError' });
      await render({ muted: true });
      expect(host.querySelector('[aria-label="Reproduzir"]')).not.toBeNull();
      await act(async () => { (host.querySelector('[aria-label="Reproduzir"]') as HTMLButtonElement).click(); });
      expect(mocks.unlock).toHaveBeenCalledWith({ muted: true });
      expect(video()!.muted).toBe(true);
      mocks.unlock.mockClear();
      await render({ muted: false });
      await act(async () => { (host.querySelector('[aria-label="Reproduzir"]') as HTMLButtonElement).click(); });
      expect(mocks.unlock).toHaveBeenCalledWith({ muted: false });
    });
  });

  describe('a sponsored clip (HIMMIH Ads, placement SHORTS)', () => {
    const clip = {
      url: '/media/ads/acc/clip.mp4', poster: '/media/ads/acc/poster.jpg', width: 720, height: 1280, label: 'Estude em Lisboa',
    };
    async function renderClip(props: Record<string, unknown> = {}) {
      await act(async () => {
        root.render(React.createElement(ShortPlayer, {
          clip, isActive: true, isNear: true, isNext: false, muted: true, surface: 'for_you', ...props,
        } as React.ComponentProps<typeof ShortPlayer>));
      });
    }

    it('plays the public clip through a pooled element, with its poster under it and no token', async () => {
      await renderClip();
      expect(video()!.getAttribute('src')).toBe('/media/ads/acc/clip.mp4');
      expect(host.querySelector('img')?.getAttribute('src')).toBe('/media/ads/acc/poster.jpg');
      // Only the pool's own elements carry this: sound unlocked once is kept from card to card.
      expect(video()!.hasAttribute('webkit-playsinline')).toBe(true);
      expect(video()!.getAttribute('aria-label')).toBe('Estude em Lisboa');
      // Sponsored clips keep width-first real height the same way as organic Shorts.
      expect(video()!.className).toContain('object-contain');
      expect(video()!.className).toContain('w-full');
      expect(video()!.className).toContain('h-auto');
    });

    it('records nothing for the Shorts ranking — no impression, view, progress or completion', async () => {
      mocks.engagement.mockClear();
      const onPlaybackComplete = vi.fn();
      await renderClip({ onPlaybackComplete });
      await fire('playing');
      await fire('timeupdate');
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      await fire('ended');
      expect(onPlaybackComplete).toHaveBeenCalledTimes(1);
      act(() => root.unmount());
      expect(mocks.engagement).not.toHaveBeenCalled();
      root = createRoot(host);
    });

    it('says when it is really playing, and when it stops', async () => {
      const onPlayingChange = vi.fn();
      await renderClip({ onPlayingChange });
      await fire('playing');
      expect(onPlayingChange).toHaveBeenLastCalledWith(true);
      for (const stop of ['pause', 'waiting', 'error']) {
        await fire('playing');
        await fire(stop);
        expect(onPlayingChange, stop).toHaveBeenLastCalledWith(false);
      }
    });

    it('never asks the feed for a token, even when the media answers "expired"', async () => {
      mocks.classify.mockResolvedValue('expired');
      const onPlaybackError = vi.fn();
      await renderClip({ onPlaybackError });
      await fire('error');
      expect(onPlaybackError).not.toHaveBeenCalled();
    });
  });

  it('sends a Short\'s telemetry once, when the viewer moves on — not every few seconds', async () => {
    mocks.engagement.mockClear();
    await render({ isActive: true });
    // Ten seconds of watching used to be two writes already (one every 5 s).
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(mocks.engagement).not.toHaveBeenCalled();
    act(() => root.unmount());
    expect(mocks.engagement).toHaveBeenCalledTimes(1);
    root = createRoot(host);
  });

  it('sends what is pending when the page is hidden, as a request that outlives the page', async () => {
    mocks.engagement.mockClear();
    mocks.exit.mockClear();
    await render({ isActive: true });
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    visibility.mockRestore();
    expect(mocks.exit).toHaveBeenCalledWith('short-1', [{ type: 'impression' }], 'for_you');
    // Nothing left for the ordinary path to send twice.
    act(() => root.unmount());
    expect(mocks.engagement).not.toHaveBeenCalled();
    root = createRoot(host);
  });

  it('sends what is pending when the page is closed (pagehide)', async () => {
    mocks.exit.mockClear();
    await render({ isActive: true });
    await act(async () => { window.dispatchEvent(new Event('pagehide')); });
    expect(mocks.exit).toHaveBeenCalledWith('short-1', [{ type: 'impression' }], 'for_you');
  });

  it('records an impression only once the card is actually on screen', async () => {
    mocks.engagement.mockClear();
    await render({ isActive: false, isNext: true });
    act(() => root.unmount());
    // Mounted beside the active card and never reached: not an impression.
    expect(mocks.engagement).not.toHaveBeenCalled();
    root = createRoot(host);
    await render({ isActive: true });
    act(() => root.unmount());
    expect(mocks.engagement).toHaveBeenCalledWith('short-1', [{ type: 'impression' }], 'for_you');
    root = createRoot(host);
  });
});
