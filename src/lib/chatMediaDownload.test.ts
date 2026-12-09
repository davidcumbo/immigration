import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chatMediaDownloadId,
  chatMediaLqipUrl,
  hasChatMediaDownloaded,
  markChatMediaDownloaded,
} from './chatMediaDownload';

describe('chatMediaDownload', () => {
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

  it('derives LQIP sibling paths for chat and group photos only', () => {
    expect(chatMediaLqipUrl('/media/chat_images/u1/abc.jpg')).toBe('/media/chat_images/u1/abc.lqip.webp');
    expect(chatMediaLqipUrl('/media/group-images/u1/xyz.webp')).toBe('/media/group-images/u1/xyz.lqip.webp');
    expect(chatMediaLqipUrl('https://immitrip.com/media/chat_images/u1/abc.png')).toBe(
      '/media/chat_images/u1/abc.lqip.webp',
    );
    expect(chatMediaLqipUrl('/media/avatars/u1/abc.jpg')).toBeNull();
    expect(chatMediaLqipUrl('/media/chat_images/u1/abc.lqip.webp')).toBeNull();
  });

  it('remembers downloads only on this device', () => {
    const url = '/media/chat_images/u1/photo.jpg';
    expect(hasChatMediaDownloaded(url)).toBe(false);
    markChatMediaDownloaded(url);
    expect(hasChatMediaDownloaded(url)).toBe(true);
    expect(hasChatMediaDownloaded(`https://immitrip.com${url}?x=1`)).toBe(true);
    expect(chatMediaDownloadId(url)).toBe(url);
  });
});
