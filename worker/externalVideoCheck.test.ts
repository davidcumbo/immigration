import { describe, expect, it, vi } from 'vitest';
import {
  externalVideoClaim,
  fetchExternalVideoTitle,
  normalizeExternalVideoId,
} from './externalVideoCheck';

describe('external video check', () => {
  it('accepts only an 11-character id', () => {
    expect(normalizeExternalVideoId('dQw4w9wgGcQ')).toBe('dQw4w9wgGcQ');
    expect(normalizeExternalVideoId('short')).toBeNull();
    expect(normalizeExternalVideoId('https://example.test/x')).toBeNull();
  });

  it('flags guaranteed visa or job claims and leaves ordinary titles alone', () => {
    expect(externalVideoClaim('100% guaranteed visa today')).toBe(true);
    expect(externalVideoClaim('Visto garantido em 7 dias')).toBe(true);
    expect(externalVideoClaim('Guaranteed job in Lisbon')).toBe(true);
    expect(externalVideoClaim('Como pedir o visto de trabalho')).toBe(false);
  });

  it('treats a missing oEmbed answer as a video that does not exist', async () => {
    const missing = vi.fn(async () => new Response('no', { status: 404 }));
    await expect(fetchExternalVideoTitle('dQw4w9wgGcQ', missing as unknown as typeof fetch)).resolves.toEqual({ ok: false });

    const found = vi.fn(async () => Response.json({ title: 'Pedido de visto' }));
    await expect(fetchExternalVideoTitle('dQw4w9wgGcQ', found as unknown as typeof fetch)).resolves.toEqual({
      ok: true,
      title: 'Pedido de visto',
    });
  });
});
