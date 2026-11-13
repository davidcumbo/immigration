// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import {
  appSoundsOn, setAppSounds, setShortsAutoAdvance, setShortsStartWithSound, setStoriesStartWithSound,
  shortsAutoAdvance, shortsStartWithSound, storiesStartWithSound, usePlaybackMuted,
} from './playbackPrefs';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

describe('playback switches', () => {
  it('starts with sound and alerts on, and hands-free advance off', () => {
    expect(appSoundsOn()).toBe(true);
    expect(shortsStartWithSound()).toBe(true);
    expect(storiesStartWithSound()).toBe(true);
    expect(shortsAutoAdvance()).toBe(false);
  });

  it('trusts only the exact stored words', () => {
    localStorage.setItem('himmih-app-sounds', '<script>');
    localStorage.setItem('himmih-shorts-sound', 'false');
    localStorage.setItem('himmih-stories-sound', 'FALSE');
    localStorage.setItem('himmih-shorts-advance', 'true');
    expect(appSoundsOn()).toBe(true);
    expect(shortsStartWithSound()).toBe(false);
    expect(storiesStartWithSound()).toBe(true);
    expect(shortsAutoAdvance()).toBe(true);
    setAppSounds(false);
    setShortsStartWithSound(true);
    setStoriesStartWithSound(false);
    setShortsAutoAdvance(false);
    expect(localStorage.getItem('himmih-app-sounds')).toBe('false');
    expect(localStorage.getItem('himmih-shorts-sound')).toBeNull();
    expect(localStorage.getItem('himmih-stories-sound')).toBe('false');
    expect(localStorage.getItem('himmih-shorts-advance')).toBeNull();
  });
});

function MuteProbe({ starts }: { starts: () => boolean }) {
  const [muted, setMuted] = usePlaybackMuted(starts);
  return createElement('button', { type: 'button', onClick: () => setMuted(!muted) }, muted ? 'muted' : 'sound');
}

describe('a player opens from the switch', () => {
  it('follows the switch until the speaker is tapped', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => { root.render(createElement(MuteProbe, { starts: shortsStartWithSound })); });
    expect(host.textContent).toBe('sound');
    await act(async () => { setShortsStartWithSound(false); });
    expect(host.textContent).toBe('muted');
    await act(async () => { host.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    expect(host.textContent).toBe('sound');
    await act(async () => { setShortsStartWithSound(false); });
    expect(host.textContent).toBe('sound');
    await act(async () => root.unmount());
    host.remove();
  });
});
