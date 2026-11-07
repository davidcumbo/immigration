import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Every HIMMIH Business picture is compressed on the device before it is sent (AGENTS.md, "Media
 * Uploads"): what reaches the upload route is what prepareImageForUpload produced, never the file the
 * member picked. The Worker measures it again regardless (worker/business/business.test.ts).
 */
const prepared = vi.hoisted(() => ({ calls: [] as Array<{ name: string; profile: string }> }));

vi.mock('../lib/imageCompression', () => ({
  prepareImageForUpload: vi.fn(async (_file: Blob, name: string, profile: string) => {
    prepared.calls.push({ name, profile });
    return { file: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }), name: 'compressed.webp' };
  }),
}));

const { uploadMarketImage, uploadOrganizationImage, uploadPartnerImage } = await import('./api');

const ORG = '33333333-3333-4333-8333-333333333333';

afterEach(() => {
  prepared.calls.length = 0;
  vi.unstubAllGlobals();
});

async function sentFile(upload: (orgId: string, file: File) => Promise<string>, picked: File) {
  const sent: Array<{ path: string; file: File }> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ path: String(input), file: (init?.body as FormData).get('file') as File });
    return new Response(JSON.stringify({ data: { url: '/media/stored.webp' } }), { status: 200 });
  }));
  await expect(upload(ORG, picked)).resolves.toBe('/media/stored.webp');
  expect(sent).toHaveLength(1);
  return sent[0];
}

describe('HIMMIH Business picture uploads', () => {
  const picked = () => new File([new Uint8Array(4096)], 'camera.jpg', { type: 'image/jpeg' });

  it.each([
    ['a HIMMIH Partners offer image', uploadPartnerImage, `/api/biz/partners/image?org=${ORG}`],
    ['a HIMMIH BUY product photo', uploadMarketImage, `/api/biz/market/image?org=${ORG}`],
    ["the organization's logo or cover", uploadOrganizationImage, `/api/biz/org/image?org=${ORG}`],
  ])('sends %s only after compressing it on the device', async (_label, upload, path) => {
    const { path: sentTo, file } = await sentFile(upload, picked());
    expect(sentTo).toBe(path);
    expect(prepared.calls).toEqual([{ name: 'camera.jpg', profile: 'standard' }]);
    expect(file.name).toBe('compressed.webp');
    expect(file.size).toBe(3);
  });
});
