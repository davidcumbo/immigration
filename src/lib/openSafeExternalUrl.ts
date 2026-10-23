import { safeExternalHref } from './safeUrl';

/**
 * Opens a web URL in a new tab only when it passes the platform's URL rules (safeUrl.ts), with no
 * opener and no referrer. The one place the app calls window.open (scripts/security-gate.mjs). It
 * lives apart from safeUrl.ts so the validators name nothing of the DOM and the Worker can import
 * them as they are.
 */
export function openSafeExternalUrl(value: unknown): boolean {
  const href = safeExternalHref(value);
  if (!href || typeof window === 'undefined') return false;
  const opened = window.open(href, '_blank', 'noopener,noreferrer');
  if (opened) opened.opener = null;
  return true;
}
