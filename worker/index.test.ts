import { describe, it, expect } from 'vitest';
import {
  normalizeContents,
  buildRestBody,
  extFromName,
  makeSignedUrl,
  verifySignature,
} from './index';

const env: any = { SIGNING_SECRET: 'test-secret-123' };

describe('normalizeContents (Gemini payload translation)', () => {
  it('wraps a plain string prompt', () => {
    expect(normalizeContents('hello')).toEqual([{ role: 'user', parts: [{ text: 'hello' }] }]);
  });

  it('passes a contents array through unchanged', () => {
    const arr = [{ role: 'user', parts: [{ text: 'x' }] }];
    expect(normalizeContents(arr)).toBe(arr);
  });

  it('wraps a { parts } object as a user turn', () => {
    expect(normalizeContents({ parts: [{ text: 'y' }] })).toEqual([
      { role: 'user', parts: [{ text: 'y' }] },
    ]);
  });
});

describe('buildRestBody', () => {
  it('maps SDK config onto generationConfig + systemInstruction', () => {
    const body = buildRestBody('hi', {
      temperature: 0.7,
      responseMimeType: 'application/json',
      systemInstruction: 'be nice',
    });
    expect(body.generationConfig).toEqual({ temperature: 0.7, responseMimeType: 'application/json' });
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'be nice' }] });
    expect(body.contents[0].parts[0].text).toBe('hi');
  });

  it('omits generationConfig when no config is given', () => {
    const body = buildRestBody('hi', undefined);
    expect(body.generationConfig).toBeUndefined();
    expect(body.systemInstruction).toBeUndefined();
  });
});

describe('extFromName', () => {
  it('extracts a lowercase extension', () => {
    expect(extFromName('Passport.JPG')).toBe('jpg');
  });
  it('falls back to "bin" when there is no extension', () => {
    expect(extFromName('noextension')).toBe('bin');
  });
});

describe('signed URLs (security-critical)', () => {
  it('round-trips: a freshly minted URL verifies', async () => {
    const url = await makeSignedUrl('https://x.dev', 'private/journey/u1/a.png', env);
    const u = new URL(url);
    const key = decodeURIComponent(u.pathname.slice('/private/'.length));
    const ok = await verifySignature(key, u.searchParams.get('exp'), u.searchParams.get('sig'), env);
    expect(ok).toBe(true);
  });

  it('rejects a tampered key (signature no longer matches)', async () => {
    const url = await makeSignedUrl('https://x.dev', 'private/journey/u1/a.png', env);
    const u = new URL(url);
    const ok = await verifySignature(
      'private/journey/u1/SOMEONE_ELSE.png',
      u.searchParams.get('exp'),
      u.searchParams.get('sig'),
      env
    );
    expect(ok).toBe(false);
  });

  it('rejects an expired URL', async () => {
    const key = 'private/journey/u1/a.png';
    const url = await makeSignedUrl('https://x.dev', key, env, -10); // exp in the past
    const u = new URL(url);
    const ok = await verifySignature(key, u.searchParams.get('exp'), u.searchParams.get('sig'), env);
    expect(ok).toBe(false);
  });

  it('rejects a forged signature', async () => {
    const future = String(Math.floor(Date.now() / 1000) + 100);
    const ok = await verifySignature('private/journey/u1/a.png', future, 'deadbeef', env);
    expect(ok).toBe(false);
  });

  it('rejects when a different secret was used', async () => {
    const url = await makeSignedUrl('https://x.dev', 'private/journey/u1/a.png', env);
    const u = new URL(url);
    const key = decodeURIComponent(u.pathname.slice('/private/'.length));
    const ok = await verifySignature(
      key,
      u.searchParams.get('exp'),
      u.searchParams.get('sig'),
      { SIGNING_SECRET: 'a-different-secret' } as any
    );
    expect(ok).toBe(false);
  });
});
