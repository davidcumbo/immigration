/**
 * ISO BMFF brands that mean a HEIF/HEIC/AVIF container (ftyp box at offset 4).
 * Shared by the browser magic-byte check and the Worker's upload sniff so an
 * iPhone photo branded `mif1` / `heix` is not refused as "corrupt" before R2.
 */
export const HEIF_IMAGE_BRANDS = Object.freeze([
  'avif', 'avis', 'heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1',
] as const);

export function isHeifFtypBrand(header: Uint8Array): boolean {
  if (header.length < 12) return false;
  const box = String.fromCharCode(header[4], header[5], header[6], header[7]);
  if (box !== 'ftyp') return false;
  const brand = String.fromCharCode(header[8], header[9], header[10], header[11]).toLowerCase();
  return (HEIF_IMAGE_BRANDS as readonly string[]).includes(brand);
}

/** True when the declared MIME is a HEIF family image (including empty-branded iPhone files). */
export function isHeifImageType(contentType: string): boolean {
  const type = contentType.toLowerCase();
  return type === 'image/heic' || type === 'image/heif';
}
