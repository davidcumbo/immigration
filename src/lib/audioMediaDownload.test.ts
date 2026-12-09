import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  audioMediaDownloadId,
  hasAudioMediaDownloaded,
  isLocalAudioSrc,
  markAudioMediaDownloaded,
} from './audioMediaDownload';

describe('audioMediaDownload', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value); },
      removeItem: (key: string) => { store.delete(key); },
      clear: () => { store.clear(); },
      key: () => null,
      get length() { return store.size; },
    });
  });

  it('remembers downloads only on this device', () => {
    const url = '/media/audios/u1/note.webm';
    expect(hasAudioMediaDownloaded(url)).toBe(false);
    markAudioMediaDownloaded(url);
    expect(hasAudioMediaDownloaded(url)).toBe(true);
    expect(hasAudioMediaDownloaded(`https://immitrip.com${url}?x=1`)).toBe(true);
    expect(audioMediaDownloadId(url)).toBe(url);
  });

  it('treats blob/data previews as local (no gate)', () => {
    expect(isLocalAudioSrc('blob:https://immitrip.com/abc')).toBe(true);
    expect(isLocalAudioSrc('data:audio/webm;base64,xx')).toBe(true);
    expect(isLocalAudioSrc('/media/audios/u1/note.webm')).toBe(false);
  });
});
