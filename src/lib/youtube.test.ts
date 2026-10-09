import { describe, expect, it } from 'vitest';
import {
  parseYouTubeLink, youtubeEmbedUrl, youtubeIdOf, youtubeThumbnail, youtubeThumbnailSrcSet, youtubeWatchUrl,
} from './youtube';

const ID = 'dQw4w9WgXcQ';

describe('parseYouTubeLink', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s`,
    `https://m.youtube.com/watch?feature=share&v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abcdef`,
    `https://www.youtube.com/shorts/${ID}?feature=share`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `youtube.com/watch?v=${ID}`,
    `  https://youtu.be/${ID}  `,
  ])('finds the video in %s', (link) => {
    expect(parseYouTubeLink(link)).toBe(ID);
  });

  it.each([
    '',
    'not a link',
    `https://evil.example/watch?v=${ID}`,
    `https://youtube.com.evil.example/watch?v=${ID}`,
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/watch?v=abc<script>x',
    `https://www.youtube.com/channel/${ID}`,
    `javascript:alert(1)//youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID} trailing words`,
  ])('refuses %s', (link) => {
    expect(parseYouTubeLink(link)).toBeNull();
  });
});

describe('youtubeIdOf (stored posts)', () => {
  it('reads strict links and, for older posts, the old pattern — but only a real id', () => {
    expect(youtubeIdOf(`https://www.youtube.com/watch?v=${ID}`)).toBe(ID);
    expect(youtubeIdOf(`www.youtube.com/watch?v=${ID}`)).toBe(ID);
    expect(youtubeIdOf(null)).toBeNull();
    expect(youtubeIdOf('https://www.youtube.com/watch?v=abc"onerr')).toBeNull();
  });
});

describe('what is built from an id', () => {
  it('stores one canonical link', () => {
    expect(youtubeWatchUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`);
  });

  it('takes thumbnails from YouTube\'s image host', () => {
    expect(youtubeThumbnail(ID)).toBe(`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`);
    expect(youtubeThumbnail(ID, 'mq')).toBe(`https://i.ytimg.com/vi/${ID}/mqdefault.jpg`);
    expect(youtubeThumbnailSrcSet(ID)).toContain('320w');
  });

  it('embeds without other channels\' videos, inline, and plays only when asked', () => {
    const url = new URL(youtubeEmbedUrl(ID, { autoplay: true }));
    expect(url.origin).toBe('https://www.youtube.com');
    expect(url.pathname).toBe(`/embed/${ID}`);
    expect(url.searchParams.get('rel')).toBe('0');
    expect(url.searchParams.get('playsinline')).toBe('1');
    expect(url.searchParams.get('autoplay')).toBe('1');
    expect(new URL(youtubeEmbedUrl(ID)).searchParams.has('autoplay')).toBe(false);
  });
});
