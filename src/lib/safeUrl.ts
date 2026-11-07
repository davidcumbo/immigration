const MAX_URL_LENGTH = 2048;

const UNSAFE_URL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;

type SafeHrefOptions = {
  allowRelative?: boolean;
  allowContact?: boolean;
};

export function safeHref(
  value: unknown,
  { allowRelative = false, allowContact = false }: SafeHrefOptions = {},
): string | undefined {
  if (typeof value !== 'string') return undefined;
  const candidate = value.trim();

  if (
    !candidate ||
    candidate.length > MAX_URL_LENGTH ||
    UNSAFE_URL_CHARACTERS.test(candidate) ||
    candidate.includes('\\')
  ) return undefined;

  if (allowRelative && candidate.startsWith('/') && !candidate.startsWith('//')) {
    return candidate;
  }

  if (allowContact && candidate.startsWith('mailto:')) {
    const address = candidate.slice('mailto:'.length);
    return /^[^\s@/?#]+@[^\s@/?#]+\.[^\s@/?#]+$/.test(address) ? candidate : undefined;
  }

  if (allowContact && candidate.startsWith('tel:')) {
    const number = candidate.slice('tel:'.length);
    return /^\+?[0-9(). -]{5,30}$/.test(number) ? candidate : undefined;
  }

  if (!/^https?:\/\//i.test(candidate)) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return undefined;
  }

  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    return undefined;
  }
  return parsed.href;
}

export function safeExternalHref(value: unknown): string | undefined {
  return safeHref(value);
}

export function safeHttpsHref(value: unknown): string | undefined {
  const href = safeExternalHref(value);
  return href?.startsWith('https://') ? href : undefined;
}

const MEDIA_PATH_PREFIX = '/media/';
/** Any origin will do: it only lets the URL parser resolve a site path the way a browser will. */
const PATH_RESOLUTION_BASE = 'https://media.invalid';
/** A segment the URL parser reads as "this folder" or "one up": "." and "..", in any percent-encoded spelling. */
const DOT_SEGMENT = /^(?:\.|%2e){1,2}$/i;

/**
 * A picture the platform may load: an https URL, or a path under /media/ on this site — where
 * uploaded avatars and logos are kept, and the form most of them are stored in (measured
 * 2026-10-22: 11 of 13 avatars and every logo). A path that climbs out of /media/ is refused.
 *
 * The path is judged as the browser will request it, not as it is spelled: the URL parser also
 * reads "%2e%2e", ".%2E" and "%2E." as "..", so "/media/%2e%2e/api/x" loads /api/x. A path with
 * any dot segment is refused outright — an upload is never stored under one — and what remains
 * must still resolve under /media/ on this site. Backslashes and control characters, which the
 * parser rewrites or drops, are refused by safeHref before this.
 */
export function safeMediaSrc(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const candidate = value.trim();
  if (candidate.startsWith('/')) {
    const path = safeHref(candidate, { allowRelative: true });
    if (!path?.startsWith(MEDIA_PATH_PREFIX)) return undefined;
    const pathname = path.split(/[?#]/, 1)[0];
    if (pathname.split('/').some((segment) => DOT_SEGMENT.test(segment))) return undefined;
    let resolved: URL;
    try {
      resolved = new URL(path, PATH_RESOLUTION_BASE);
    } catch {
      return undefined;
    }
    return resolved.origin === PATH_RESOLUTION_BASE && resolved.pathname.startsWith(MEDIA_PATH_PREFIX) ? path : undefined;
  }
  return safeHttpsHref(candidate);
}

export function safeContactHref(value: unknown): string | undefined {
  return safeHref(value, { allowContact: true });
}

export function messagingNumberHref(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const phone = value.replace(/\D/g, '');
  return phone.length >= 7 && phone.length <= 15 ? `https://wa.me/${phone}` : undefined;
}

export function socialHandleHref(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const handle = value.trim().replace(/^@/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(handle)
    ? `https://www.instagram.com/${handle}/`
    : undefined;
}