/**
 * The image source for a TOTP enrolment QR code.
 *
 * supabase-js hands the QR back as `data:image/svg+xml;utf-8,<svg …>` with the SVG NOT
 * percent-encoded, and a "#" inside it (a colour such as fill="#000") ends the URI right there —
 * the browser shows a broken image. Raw SVG, bare or behind that prefix, is encoded here; any other
 * data URI (already encoded, or base64) is used as it is. Still an <img>, never inline markup, so
 * the SVG cannot run script.
 */
export function qrImageSrc(qr: string): string {
  const svg = qr.replace(/^data:image\/svg\+xml;(?:charset=)?utf-?8,/i, '');
  return svg.trimStart().startsWith('<') ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : qr;
}
