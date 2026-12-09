// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceNotePlayer } from './VoiceNotePlayer';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });


/**
 * Runtime proof: mounting a remote voice note does not set <audio src>.
 * Play arms the element with the mediaSrc URL.
 */
describe('VoiceNotePlayer runtime src gate', () => {
  it('keeps audio src empty until play, then attaches the media URL', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => { store.clear(); },
      key: () => null,
      get length() { return store.size; },
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const remote = '/media/audios/u1/note.webm';

    await act(async () => {
      root.render(createElement(VoiceNotePlayer, { src: remote, variant: 'card' }));
    });

    const audio = host.querySelector('audio');
    expect(audio).toBeTruthy();
    expect(audio?.getAttribute('src')).toBeNull();
    expect(audio?.preload).toBe('none');

    const playBtn = host.querySelector('button.vnp-play') as HTMLButtonElement;
    expect(playBtn).toBeTruthy();

    // play() may reject without a real media pipeline in jsdom — that is fine;
    // the gate under test is whether src was attached on the click path.
    const playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    await act(async () => {
      playBtn.click();
    });

    const armed = host.querySelector('audio');
    expect(armed?.getAttribute('src') || armed?.src || '').toContain('/media/audios/u1/note.webm');
    playSpy.mockRestore();

    await act(async () => {
      root.unmount();
    });
    host.remove();
  });
});
