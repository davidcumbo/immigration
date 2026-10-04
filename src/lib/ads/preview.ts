/**
 * Staff preview of ad placements (`?adsPreview=1`).
 *
 * Opening any page with `?adsPreview=1` turns the preview on for the rest of this tab's session,
 * and `?adsPreview=0` turns it off. While it is on, the inventory is read from the staff-only
 * preview endpoint — every placement, switched on or not, and ads still in review — so a surface
 * can be checked in production before its switch is flipped. The flag is only a request: the
 * database refuses the preview to anyone who is not staff (the client then falls back to the
 * public inventory), and every event sent while previewing is recorded as a non-billable preview.
 */

const STORAGE_KEY = 'himmih.adsPreview';

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Reads (and applies) the URL switch, then answers whether preview is on for this tab. */
export function readAdsPreviewFlag(): boolean {
  const store = storage();
  if (typeof window !== 'undefined') {
    try {
      const requested = new URLSearchParams(window.location.search).get('adsPreview');
      if (requested === '1') store?.setItem(STORAGE_KEY, '1');
      else if (requested === '0') store?.removeItem(STORAGE_KEY);
    } catch {
      // A malformed location or blocked storage simply leaves preview off.
    }
  }
  try {
    return store?.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
