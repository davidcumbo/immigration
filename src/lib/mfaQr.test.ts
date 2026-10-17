import { describe, expect, it } from 'vitest';
import { qrImageSrc } from './mfaQr';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#000" width="9" height="9"/></svg>';

describe('the enrolment QR image source', () => {
  it('encodes the raw SVG supabase-js puts behind its data: prefix, so a "#" cannot cut the URI', () => {
    const src = qrImageSrc(`data:image/svg+xml;utf-8,${SVG}`);
    expect(src).toBe(`data:image/svg+xml;utf8,${encodeURIComponent(SVG)}`);
    expect(src).not.toContain('#');
  });

  it('encodes a bare SVG the same way', () => {
    expect(qrImageSrc(SVG)).toBe(`data:image/svg+xml;utf8,${encodeURIComponent(SVG)}`);
  });

  it('leaves an already encoded or base64 data URI alone', () => {
    const encoded = `data:image/svg+xml;utf8,${encodeURIComponent(SVG)}`;
    expect(qrImageSrc(encoded)).toBe(encoded);
    expect(qrImageSrc('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
  });
});
