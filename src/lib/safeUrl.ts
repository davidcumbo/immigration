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

export function safeContactHref(value: unknown): string | undefined {
  return safeHref(value, { allowContact: true });
}

export function safeWhatsAppHref(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const phone = value.replace(/\D/g, '');
  return phone.length >= 7 && phone.length <= 15 ? `https://wa.me/${phone}` : undefined;
}

export function safeInstagramHref(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const handle = value.trim().replace(/^@/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(handle)
    ? `https://www.instagram.com/${handle}/`
    : undefined;
}

export function openSafeExternalUrl(value: unknown): boolean {
  const href = safeExternalHref(value);
  if (!href || typeof window === 'undefined') return false;
  const opened = window.open(href, '_blank', 'noopener,noreferrer');
  if (opened) opened.opener = null;
  return true;
}