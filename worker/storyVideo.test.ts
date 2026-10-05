import { describe, it, expect } from 'vitest';
import {
  STORY_VIDEO_LIMITS,
  isStoryId,
  mintStoryPlaybackToken,
  posterExtensionFor,
  resolveStoryPlaybackKey,
  sniffPosterContentType,
  storyPosterCandidateKeys,
  storyPosterKeyFor,
  storyTempKeyFor,
  storyVideoKeyFor,
  verifyStoryPlaybackToken,
} from './storyVideo';
import { mintPlaybackToken, verifyPlaybackToken } from './shorts';
import type { Env } from './index';

const env = { SIGNING_SECRET: 'story-test-secret' } as unknown as Env;

const STORY_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const OTHER_ID = '11111111-2222-3333-4444-555555555555';
const USER_ID = '99999999-8888-7777-6666-555555555555';

// --- Path handling: the object-key attack surface ----------------------------------------
describe('resolveStoryPlaybackKey', () => {
  it('maps the one playable file into the story own namespace', () => {
    expect(resolveStoryPlaybackKey(STORY_ID, 'video.mp4')).toBe(`stories/video/${STORY_ID}/video.mp4`);
  });

  it('refuses any other filename — a story has exactly one playable object', () => {
    for (const file of ['poster.webp', 'video.m3u8', 'source', 'video.mp4.bak', '']) {
      expect(resolveStoryPlaybackKey(STORY_ID, file)).toBeNull();
    }
  });

  it('refuses traversal and separators in the filename', () => {
    for (const file of ['../video.mp4', '../../shorts/final/x/video.mp4', 'a/video.mp4', './video.mp4']) {
      expect(resolveStoryPlaybackKey(STORY_ID, file)).toBeNull();
    }
  });

  it('refuses anything that is not a uuid as the story id', () => {
    for (const id of ['', 'not-a-uuid', '../../etc', `${STORY_ID}/..`, 'stories']) {
      expect(resolveStoryPlaybackKey(id, 'video.mp4')).toBeNull();
    }
  });
});

describe('isStoryId', () => {
  it('accepts a uuid and rejects everything else', () => {
    expect(isStoryId(STORY_ID)).toBe(true);
    expect(isStoryId(null)).toBe(false);
    expect(isStoryId(undefined)).toBe(false);
    expect(isStoryId(`${STORY_ID}x`)).toBe(false);
  });
});

describe('key builders', () => {
  it('puts every story object under the stories/ prefix', () => {
    // This is the property the R2 lifecycle rule depends on. An object written outside
    // `stories/` would never be expired and would leak exactly the way the old
    // publicity-screens/ layout did — see docs/story-media-lifecycle.md.
    const keys = [
      storyTempKeyFor(USER_ID, STORY_ID),
      storyVideoKeyFor(STORY_ID),
      storyPosterKeyFor(USER_ID, STORY_ID),
    ];
    for (const key of keys) expect(key.startsWith('stories/')).toBe(true);
  });

  it('namespaces temp by user+upload, video by story, poster by user+story', () => {
    expect(storyTempKeyFor(USER_ID, STORY_ID)).toBe(`stories/temp/${USER_ID}/${STORY_ID}/source`);
    expect(storyVideoKeyFor(STORY_ID)).toBe(`stories/video/${STORY_ID}/video.mp4`);
    expect(storyPosterKeyFor(USER_ID, STORY_ID)).toBe(`stories/${USER_ID}/${STORY_ID}/poster.webp`);
  });

  it('never collides with the shorts/ prefix', () => {
    expect(storyVideoKeyFor(STORY_ID).startsWith('shorts/')).toBe(false);
  });
});

// --- Playback tokens ---------------------------------------------------------------------
describe('story playback tokens', () => {
  it('verifies a freshly minted token', async () => {
    const token = await mintStoryPlaybackToken(STORY_ID, env);
    expect(await verifyStoryPlaybackToken(STORY_ID, String(token.exp), token.sig, env)).toBe(true);
  });

  it('does not verify for a DIFFERENT story', async () => {
    const token = await mintStoryPlaybackToken(STORY_ID, env);
    expect(await verifyStoryPlaybackToken(OTHER_ID, String(token.exp), token.sig, env)).toBe(false);
  });

  it('rejects an expired token', async () => {
    const token = await mintStoryPlaybackToken(STORY_ID, env, -60);
    expect(await verifyStoryPlaybackToken(STORY_ID, String(token.exp), token.sig, env)).toBe(false);
  });

  it('rejects a tampered expiry (the signature covers it)', async () => {
    const token = await mintStoryPlaybackToken(STORY_ID, env);
    expect(await verifyStoryPlaybackToken(STORY_ID, String(token.exp + 86400), token.sig, env)).toBe(false);
  });

  it('rejects missing or malformed parameters', async () => {
    expect(await verifyStoryPlaybackToken(STORY_ID, null, null, env)).toBe(false);
    expect(await verifyStoryPlaybackToken(STORY_ID, 'abc', 'deadbeef', env)).toBe(false);
    expect(await verifyStoryPlaybackToken(STORY_ID, '9999999999', '', env)).toBe(false);
  });

  it('rejects a signature minted with a different secret', async () => {
    const token = await mintStoryPlaybackToken(STORY_ID, { SIGNING_SECRET: 'other' } as unknown as Env);
    expect(await verifyStoryPlaybackToken(STORY_ID, String(token.exp), token.sig, env)).toBe(false);
  });

  // The reason the scope string is mixed into the HMAC at all. Shorts and stories are
  // separate id spaces today, but nothing guarantees they stay disjoint, and a token that
  // crossed between them would let a Shorts viewer pull a story video (or the reverse)
  // straight out of R2 without the story ever being checked for visibility.
  it('does not accept a SHORTS token for a story with the same id', async () => {
    const shortsToken = await mintPlaybackToken(STORY_ID, env);
    expect(await verifyStoryPlaybackToken(STORY_ID, String(shortsToken.exp), shortsToken.sig, env)).toBe(false);
  });

  it('does not accept a STORY token for a short with the same id', async () => {
    const storyToken = await mintStoryPlaybackToken(STORY_ID, env);
    expect(await verifyPlaybackToken(STORY_ID, String(storyToken.exp), storyToken.sig, env)).toBe(false);
  });
});

// --- Poster format -----------------------------------------------------------------------
// The regression this guards: requiring WebP made publishing a video story IMPOSSIBLE on
// iPhone. Safari ignores canvas.toBlob(..., 'image/webp') and returns a PNG, the Worker
// answered 415, and the story could never leave 'draft'. Found from production edge logs.
describe('sniffPosterContentType', () => {
  const webp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
  ]);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const png = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);

  it('accepts the three formats a browser can actually produce', () => {
    expect(sniffPosterContentType(webp)).toBe('image/webp');
    expect(sniffPosterContentType(jpeg)).toBe('image/jpeg');
    // The Safari case specifically.
    expect(sniffPosterContentType(png)).toBe('image/png');
  });

  it('rejects anything that is not one of them', () => {
    expect(sniffPosterContentType(new Uint8Array([0x00, 0x01, 0x02, 0x03]))).toBeNull();
    expect(sniffPosterContentType(new Uint8Array())).toBeNull();
    // An MP4 renamed to look like a poster: the bytes decide, not the request.
    expect(sniffPosterContentType(new Uint8Array([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    ]))).toBeNull();
    // A RIFF container that is NOT WebP (e.g. a WAV) must not pass as one.
    expect(sniffPosterContentType(new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00,
      0x57, 0x41, 0x56, 0x45, 0x00, 0x00, 0x00, 0x00,
    ]))).toBeNull();
  });

  it('maps each type onto the extension the key uses', () => {
    expect(posterExtensionFor('image/webp')).toBe('webp');
    expect(posterExtensionFor('image/jpeg')).toBe('jpg');
    expect(posterExtensionFor('image/png')).toBe('png');
  });
});

describe('storyPosterCandidateKeys', () => {
  it('covers every extension the poster handler can write', () => {
    const candidates = storyPosterCandidateKeys(USER_ID, STORY_ID);
    // Publishing probes these; a format the poster route can store but publish cannot find
    // would strand the story in 'draft' exactly the way the WebP-only rule did.
    for (const type of ['image/webp', 'image/jpeg', 'image/png']) {
      expect(candidates).toContain(storyPosterKeyFor(USER_ID, STORY_ID, posterExtensionFor(type)));
    }
    for (const key of candidates) expect(key.startsWith('stories/')).toBe(true);
  });
});

describe('limits', () => {
  it('lets a story video run thirty minutes, bounded by size rather than by time', () => {
    expect(STORY_VIDEO_LIMITS.MAX_DURATION_SECONDS).toBe(30 * 60);
    expect(STORY_VIDEO_LIMITS.MAX_SOURCE_BYTES).toBe(50 * 1024 * 1024);
    // Every part of the largest accepted file must be addressable.
    expect(STORY_VIDEO_LIMITS.MAX_PARTS * STORY_VIDEO_LIMITS.DEFAULT_PART_BYTES)
      .toBeGreaterThanOrEqual(STORY_VIDEO_LIMITS.MAX_SOURCE_BYTES);
  });

  it('issues playback tokens that outlast the longest story', () => {
    // A token that expired mid-video would stop playback with a 403.
    expect(STORY_VIDEO_LIMITS.PLAYBACK_TOKEN_TTL).toBeGreaterThan(STORY_VIDEO_LIMITS.MAX_DURATION_SECONDS + 45 * 60 - 1);
  });

  it('keeps the edge cache no longer than the R2 lifecycle rule', () => {
    // The lifecycle rule removes story objects after 4 days. An edge entry outliving its
    // object would keep serving a story that no longer exists anywhere else.
    const FOUR_DAYS_SECONDS = 4 * 24 * 3600;
    expect(STORY_VIDEO_LIMITS.MEDIA_CACHE_SECONDS).toBeLessThan(FOUR_DAYS_SECONDS);
  });

  it('allows enough parts to carry a maximum-size source', () => {
    const partsNeeded = Math.ceil(STORY_VIDEO_LIMITS.MAX_SOURCE_BYTES / STORY_VIDEO_LIMITS.DEFAULT_PART_BYTES);
    expect(STORY_VIDEO_LIMITS.MAX_PARTS).toBeGreaterThanOrEqual(partsNeeded);
  });
});
