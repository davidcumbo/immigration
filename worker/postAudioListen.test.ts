import { describe, expect, it, vi } from 'vitest';
import {
  POST_AUDIO_LISTEN_ROUTE,
  handlePostAudioListen,
  parsePostAudioListenId,
} from './postAudioListen';

describe('parsePostAudioListenId', () => {
  it('accepts a uuid and rejects junk', () => {
    expect(parsePostAudioListenId('11111111-1111-4111-8111-111111111111')).toBe(
      '11111111-1111-4111-8111-111111111111',
    );
    expect(parsePostAudioListenId('not-a-uuid')).toBeNull();
    expect(parsePostAudioListenId(3)).toBeNull();
  });
});

describe('handlePostAudioListen', () => {
  it('records a listen through the viewer RPC', async () => {
    const callUserRpc = vi.fn(async () => ({ ok: true, status: 200, data: 23 }));
    const response = await handlePostAudioListen(
      new Request('https://immitrip.com/api/posts/audio-listen', {
        method: 'POST',
        headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId: '11111111-1111-4111-8111-111111111111' }),
      }),
      {
        getBearerToken: () => 't',
        getUserId: async () => 'viewer',
        allowRateLimit: async () => true,
        callUserRpc,
        json: (body, status = 200) =>
          new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
        readBoundedJson: async (req) => req.json(),
      },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ listens: 23 });
    expect(callUserRpc).toHaveBeenCalledWith(
      'record_post_audio_listen',
      { p_post_id: '11111111-1111-4111-8111-111111111111' },
      't',
    );
  });

  it('refuses a missing session', async () => {
    const response = await handlePostAudioListen(
      new Request('https://immitrip.com/api/posts/audio-listen', { method: 'POST' }),
      {
        getBearerToken: () => null,
        getUserId: async () => null,
        allowRateLimit: async () => true,
        callUserRpc: vi.fn(),
        json: (body, status = 200) => new Response(JSON.stringify(body), { status }),
        readBoundedJson: async () => ({}),
      },
    );
    expect(response.status).toBe(401);
  });
});

describe('POST_AUDIO_LISTEN_ROUTE', () => {
  it('is the posts audio-listen path', () => {
    expect(POST_AUDIO_LISTEN_ROUTE).toBe('/api/posts/audio-listen');
  });
});
