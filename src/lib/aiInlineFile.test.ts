import { describe, expect, it } from 'vitest';
import { AI_INLINE_FILE_ERROR_KEYS, IMAGE_RENDITIONS, prepareAiInlineFile, type ImageDecoder } from './aiInlineFile';
import { AI_INLINE_DATA_MAX_CHARS } from './textSecurity';
import en from './i18n/locales/en';

/** A fake decoder: each rendition "encodes" to a base64 string of the given length. */
function decoderReturning(lengthForSide: (maxSide: number) => number): ImageDecoder & { sides: number[] } {
  const sides: number[] = [];
  const decoder = (async () => (maxSide: number) => {
    sides.push(maxSide);
    return 'A'.repeat(lengthForSide(maxSide));
  }) as unknown as ImageDecoder & { sides: number[] };
  decoder.sides = sides;
  return decoder;
}

describe('prepareAiInlineFile', () => {
  it('sends a small PDF unchanged, as base64', async () => {
    const result = await prepareAiInlineFile(new Blob(['%PDF-1.7 hello'], { type: 'application/pdf' }));
    expect(result).toEqual({ ok: true, mimeType: 'application/pdf', data: btoa('%PDF-1.7 hello') });
  });

  it('refuses a PDF that cannot fit, instead of letting the server drop it', async () => {
    const bytes = Math.ceil((AI_INLINE_DATA_MAX_CHARS / 4) * 3) + 3;
    const result = await prepareAiInlineFile(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
    expect(result).toEqual({ ok: false, reason: 'too_large' });
  });

  it('never relabels a non-image document as an image', async () => {
    const docx = new Blob(['PK'], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    expect(await prepareAiInlineFile(docx)).toEqual({ ok: false, reason: 'unsupported_type' });
    expect(await prepareAiInlineFile(new Blob(['x']))).toEqual({ ok: false, reason: 'unsupported_type' });
  });

  it('shrinks an image until it fits the server ceiling', async () => {
    const decoder = decoderReturning((side) => (side > 1280 ? AI_INLINE_DATA_MAX_CHARS + 1 : AI_INLINE_DATA_MAX_CHARS - 10));
    const result = await prepareAiInlineFile(new Blob(['img'], { type: 'image/png' }), decoder);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.mimeType).toBe('image/jpeg');
      expect(result.data.length).toBeLessThanOrEqual(AI_INLINE_DATA_MAX_CHARS);
    }
    expect(decoder.sides).toEqual([2048, 1600, 1280]);
  });

  it('stops at the first rendition that fits', async () => {
    const decoder = decoderReturning(() => 1000);
    await prepareAiInlineFile(new Blob(['img'], { type: 'image/jpeg' }), decoder);
    expect(decoder.sides).toEqual([IMAGE_RENDITIONS[0].maxSide]);
  });

  it('reports too_large when even the smallest rendition does not fit', async () => {
    const decoder = decoderReturning(() => AI_INLINE_DATA_MAX_CHARS + 1);
    expect(await prepareAiInlineFile(new Blob(['img'], { type: 'image/jpeg' }), decoder))
      .toEqual({ ok: false, reason: 'too_large' });
    expect(decoder.sides).toHaveLength(IMAGE_RENDITIONS.length);
  });

  it('reports unreadable when the image cannot be decoded', async () => {
    const failing: ImageDecoder = async () => { throw new Error('image_decode_failed'); };
    expect(await prepareAiInlineFile(new Blob(['img'], { type: 'image/heic' }), failing))
      .toEqual({ ok: false, reason: 'unreadable' });
  });

  it('has a translated message for every refusal', () => {
    for (const key of Object.values(AI_INLINE_FILE_ERROR_KEYS)) {
      expect((en as Record<string, string>)[key], key).toBeTruthy();
    }
  });
});
