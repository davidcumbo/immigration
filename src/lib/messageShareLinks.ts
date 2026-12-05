/**
 * Shared content inside a direct message: platform post links and forwarded
 * message markers. Parsing is pure — no network.
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Invisible wrapper so the wire body stays plain text without a new column. */
export const FORWARD_MARKER_START = '\u200Bfwd\u200B\n';

export function encodeForwardedMessage(body: string): string {
  const text = (body || '').trim();
  if (!text) return FORWARD_MARKER_START;
  if (text.startsWith(FORWARD_MARKER_START)) return text;
  return `${FORWARD_MARKER_START}${text}`;
}

export function parseForwardedMessage(content: string | null | undefined): {
  forwarded: boolean;
  body: string;
} {
  const raw = typeof content === 'string' ? content : '';
  if (raw.startsWith(FORWARD_MARKER_START)) {
    return { forwarded: true, body: raw.slice(FORWARD_MARKER_START.length) };
  }
  return { forwarded: false, body: raw };
}

function originHost(origin: string): string | null {
  try {
    return new URL(origin).host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * When the whole message body (after stripping a forward marker) is one
 * platform post URL, return its id — for the clickable share card.
 */
export function parseSolePostShare(
  body: string,
  siteOrigin: string,
): { postId: string; href: string } | null {
  const trimmed = body.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  const host = originHost(siteOrigin);
  if (!host) return null;

  let url: URL;
  try {
    url = new URL(trimmed, siteOrigin);
  } catch {
    return null;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.host.toLowerCase() !== host) return null;

  const match = url.pathname.match(/^\/post\/([^/]+)\/?$/i);
  if (!match) return null;
  const postId = decodeURIComponent(match[1]);
  if (!UUID_RE.test(postId)) return null;

  return { postId, href: `/post/${postId}` };
}

/**
 * Split plain text into text runs and platform post links (absolute to this
 * site, or root-relative `/post/:uuid`).
 */
export function splitPostShareLinks(
  text: string,
  siteOrigin: string,
): Array<{ kind: 'text'; value: string } | { kind: 'post'; value: string; postId: string; href: string }> {
  if (!text) return [];
  const host = originHost(siteOrigin);
  if (!host) return [{ kind: 'text', value: text }];

  const escapedHost = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    String.raw`(https?:\/\/(?:www\.)?${escapedHost}\/post\/[0-9a-fA-F-]{36}\/?|\/post\/[0-9a-fA-F-]{36}\/?)`,
    'gi',
  );

  const out: Array<
    { kind: 'text'; value: string } | { kind: 'post'; value: string; postId: string; href: string }
  > = [];
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) {
      out.push({ kind: 'text', value: text.slice(last, match.index) });
    }
    const sole = parseSolePostShare(match[0], siteOrigin);
    if (sole) {
      out.push({ kind: 'post', value: match[0], postId: sole.postId, href: sole.href });
    } else {
      out.push({ kind: 'text', value: match[0] });
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ kind: 'text', value: text.slice(last) });
  return out.length ? out : [{ kind: 'text', value: text }];
}
