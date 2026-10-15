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
}));
vi.mock('../../lib/shortsClient', () => ({
  classifyShortMediaFailure: mocks.classify,
  recordShortEngagement: mocks.engagement,
  recordShortEngagementOnExit: mocks.exit,
  shortMediaUrl: (id: string, path: string | null, token: { sig: string } | undefined) =>
    path && token ? `/shorts-media/${id}/${path}?sig=${token.sig}` : null,
}));

import { ShortPlayer } from './ShortPlayer';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const short = {
  id: 'short-1', caption: 'Como é viver em Portugal', page_name: 'Página',
  video_path: 'video.mp4', poster_path: 'poster.jpg', master_manifest_path: null,
  width: 720, height: 1280, playback_type: 'mp4',
} as unknown as ShortFeedItem;
const token = { exp: 9_999_999_999, sig: 'a' };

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
  policy = () => null;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    const error = policy(this.muted);
    return error ? Promise.reject(error) : Promise.resolve();
  };
  HTMLMediaElement.prototype.pause = vi.fn();
  HTMLMediaElement.prototype.load = vi.fn();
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

  it('shows the whole frame of a 9:16 Short — never cropped at the sides — video and poster alike', async () => {
    await render();
    const poster = host.querySelector('img')!;
    // object-contain: on a phone narrower than 9:16 the frame takes the full width and the
    // leftover height stays black; object-cover cut ~18 % of the width off a 390×844 iPhone.
    expect(video()!.className).toContain('object-contain');
    expect(video()!.className).not.toContain('object-cover');
    expect(poster.className).toContain('object-contain');
    expect(poster.className).not.toContain('object-cover');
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
      // A sponsored 9:16 clip follows the Shorts rule too: never cropped at the sides.
      expect(video()!.className).toContain('object-contain');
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
