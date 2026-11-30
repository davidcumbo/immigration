import { describe, expect, it } from 'vitest';
import { isHeifFtypBrand, isHeifImageType } from './heifBrands';

function ftyp(brand: string): Uint8Array {
  const bytes = new Uint8Array(12);
  bytes.set([0, 0, 0, 24], 0);
  bytes.set([0x66, 0x74, 0x79, 0x70], 4); // ftyp
  for (let i = 0; i < 4; i++) bytes[8 + i] = brand.charCodeAt(i);
  return bytes;
}

describe('heifBrands', () => {
  it('accepts real iPhone brands the old "heic" substring check refused', () => {
    expect(isHeifFtypBrand(ftyp('mif1'))).toBe(true);
    expect(isHeifFtypBrand(ftyp('heix'))).toBe(true);
    expect(isHeifFtypBrand(ftyp('heic'))).toBe(true);
    expect(isHeifFtypBrand(ftyp('avif'))).toBe(true);
  });

  it('rejects non-HEIF containers', () => {
    expect(isHeifFtypBrand(ftyp('isom'))).toBe(false);
    expect(isHeifFtypBrand(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(false);
  });

  it('treats image/heif like image/heic', () => {
    expect(isHeifImageType('image/heic')).toBe(true);
    expect(isHeifImageType('image/heif')).toBe(true);
    expect(isHeifImageType('image/jpeg')).toBe(false);
  });
});
