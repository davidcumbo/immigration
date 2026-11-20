import DOMPurify from 'dompurify';

/** Mirrors the database constraint and bounds sanitizer/layout work for hostile input. */
export const MAX_RICH_TEXT_INPUT_LENGTH = 20_000;

const INVISIBLE_SPOOFING_CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

// This file is imported by client components (PostCard.tsx) and must run in a
// real browser — DOMPurify's default export already binds to the browser's own
// global `window`/`document`, so no JSDOM instance is needed or wanted here.
// (`jsdom` is a Node-only DOM implementation; importing it into browser code
// crashes on load — it depends on Node built-ins Vite can't polyfill and is
// missing browser globals like SharedArrayBuffer. Test files get `window`/
// `document`/`DOMParser` for free from vitest's own `@vitest-environment jsdom`
// pragma, so sanitize.test.ts needs nothing extra either.)

// Post/business content is authored as HTML by the Tiptap rich-text editor, but stored
// as a plain string — nothing stops a direct API call (bypassing the editor UI) from
// writing arbitrary HTML into that field. Since content is rendered with
// dangerouslySetInnerHTML, unsanitized input is a stored-XSS vector. Sessions are kept
// in localStorage (see supabase.ts), so a successful injection would expose the raw
// auth token to any script running on the page — sanitize before every such render.
const ALLOWED_TAGS = [
  // Tiptap itself emits paragraphs, but pasted/imported rich text can retain a
  // harmless div wrapper (including inside list items). Removing that wrapper
  // together with its content leaves empty bullets in the rendered slide.
  'div',
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike',
  'ul', 'ol', 'li', 'blockquote', 'code', 'pre',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'a', 'span', 'sub', 'sup',
];

const ALLOWED_ATTR = ['href', 'colspan', 'rowspan'];

// Tags that are NEVER allowed, even if they appear in ALLOWED_TAGS (defense in depth)
const FORBID_TAGS = [
  'script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button',
  'select', 'option', 'textarea', 'svg', 'math', 'link', 'meta', 'base',
  'applet', 'frameset', 'frame', 'ilayer', 'layer', 'xml', 'xmp',
];

// Attributes that are NEVER allowed (event handlers, style, etc.)
const FORBID_ATTR = [
  'on*', 'style', 'xmlns*', 'formaction', 'formmethod', 'formtarget',
  'formenctype', 'formnovalidate', 'accesskey', 'contenteditable',
  'spellcheck', 'translate'
];

// The URL parser silently drops tab, LF and CR anywhere in a URL and reads "\" as "/" on an http(s)
// page, so "/\evil.example" or "/&#9;/evil.example" is spelled like a path on this site and opens
// another one. INVISIBLE_SPOOFING_CONTROLS leaves these three controls alone (they are ordinary
// whitespace in text), so a link is judged against them separately. No link the editor writes
// contains any of them.
const URL_PARSER_REWRITES = /[\t\n\r\\]/;

// A relative link is resolved against a stand-in page before it is kept, so the decision is made on
// the address the browser will open, not on how the link happens to start.
const LINK_RESOLUTION_ORIGIN = 'https://site.invalid';
const LINK_RESOLUTION_BASE = `${LINK_RESOLUTION_ORIGIN}/page/`;

function staysOnThisSite(href: string): boolean {
  try {
    return new URL(href, LINK_RESOLUTION_BASE).origin === LINK_RESOLUTION_ORIGIN;
  } catch {
    return false;
  }
}

function hardenUserLinks(html: string): string {
  if (!html.includes('<a') && !html.includes('public-id-link')) return html;

  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const anchor of doc.querySelectorAll('a')) {
    const rawHref = anchor.getAttribute('href')?.trim() || '';
    const hasControls = rawHref.search(INVISIBLE_SPOOFING_CONTROLS) !== -1;
    INVISIBLE_SPOOFING_CONTROLS.lastIndex = 0;
    let safe = !hasControls
      && !URL_PARSER_REWRITES.test(rawHref)
      && rawHref.length > 0
      && rawHref.length <= 2048;
    let external = false;

    if (safe && /^(?:https?):/i.test(rawHref)) {
      try {
        const url = new URL(rawHref);
        safe = !url.username
          && !url.password
          && (url.protocol === 'http:' || url.protocol === 'https:');
        external = safe;
      } catch {
        safe = false;
      }
    } else if (safe && /^(?:mailto:|tel:)/i.test(rawHref)) {
      safe = true;
    } else if (safe) {
      safe = ((rawHref.startsWith('/') && !rawHref.startsWith('//'))
        || rawHref.startsWith('./')
        || rawHref.startsWith('../')
        || rawHref.startsWith('#')
        || rawHref.startsWith('?'))
        && staysOnThisSite(rawHref);
    }

    if (!safe) {
      anchor.removeAttribute('href');
      anchor.removeAttribute('target');
      anchor.removeAttribute('rel');
      continue;
    }

    anchor.setAttribute('rel', 'nofollow ugc noopener noreferrer');
    if (external) anchor.setAttribute('target', '_blank');
    else anchor.removeAttribute('target');
  }

  return doc.body.innerHTML;
}
/**
 * Sanitizes HTML using DOMPurify with a strict allowlist and URI filtering.
 * Blocks javascript:, data:, vbscript: and other dangerous URI schemes.
 */
export function sanitizeHtml(html: string): string {
  if (!html) return '';

  // Bound work before parsing and remove control characters used for visual URL
  // spoofing. DOMPurify remains the primary XSS boundary below.
  const bounded = html
    .slice(0, MAX_RICH_TEXT_INPUT_LENGTH)
    .replace(INVISIBLE_SPOOFING_CONTROLS, '');

  const sanitized = DOMPurify.sanitize(bounded, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_UNKNOWN_PROTOCOLS: false,
    FORBID_TAGS,
    FORBID_ATTR,
    SANITIZE_DOM: true,
    SANITIZE_NAMED_PROPS: true,
    // Only allow http:, https:, mailto:, tel: and safe relative URL shapes.
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|[^a-z]|$)/i,
    RETURN_DOM: false,
    RETURN_DOM_FRAGMENT: false,
  }) as string;

  return hardenUserLinks(sanitized);
}
// Public IDs (EDXIMMIG-USR-XXXX) are rendered as clickable chips. PostCard's click
// handler finds them by the `.public-id-link` class and reads `data-public-id`.
const PUBLIC_ID_MARKER = 'EDXIMMIG-USR-';
const PUBLIC_ID_PATTERN = 'EDXIMMIG-USR-[A-Z0-9]+';
const PUBLIC_ID_CLASS = 'public-id-link text-accent hover:underline cursor-pointer font-semibold tracking-tight';

/**
 * Sanitize, then turn every public ID into a clickable chip — operating on the
 * parsed DOM, never on the serialized HTML string.
 *
 * The previous implementation ran `sanitized.replace(/EDXIMMIG-USR-.../g, '<strong …>')`
 * over the output string. Mutating HTML *after* sanitizing it is the exact pattern
 * mXSS exploits: a regex has no idea whether the text it matched sits in a text node
 * or inside an attribute value that DOMPurify legitimately kept. A public ID appearing
 * inside `<a href="…/EDXIMMIG-USR-A1">` meant the injected `<strong class="` closed the
 * href early and the rest of the template was re-parsed as attributes on the anchor.
 *
 * Walking with SHOW_TEXT visits text nodes only, so attribute values are structurally
 * unreachable; building the chip with createElement/setAttribute/textContent means the
 * serializer escapes the content for us. Nothing here can widen the sanitizer's output.
 */
/** #tag body: 2–30 letters/digits/_ with optional inner - (same as Paths / textHighlights). */
const HASHTAG_IN_TEXT = /(^|[^\p{L}\p{N}_#])#([\p{L}\p{N}_][\p{L}\p{N}_-]{0,29})/gu;
const HASHTAG_BODY = /^[\p{L}\p{N}_](?:[\p{L}\p{N}_-]{0,28}[\p{L}\p{N}_])?$/u;

function linkPublicIdsInDoc(doc: Document): void {
  if (!doc.body.textContent?.includes(PUBLIC_ID_MARKER)) return;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const targets: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (!text.data.includes(PUBLIC_ID_MARKER)) continue;
    if (text.parentElement?.closest('.public-id-link')) continue;
    targets.push(text);
  }

  for (const text of targets) {
    const pattern = new RegExp(PUBLIC_ID_PATTERN, 'g');
    const fragment = doc.createDocumentFragment();
    let cursor = 0;
    let match: RegExpExecArray | null;

    while ((match = pattern.exec(text.data)) !== null) {
      if (match.index > cursor) {
        fragment.appendChild(doc.createTextNode(text.data.slice(cursor, match.index)));
      }
      const chip = doc.createElement('strong');
      chip.className = PUBLIC_ID_CLASS;
      chip.setAttribute('data-public-id', match[0]);
      chip.textContent = match[0];
      fragment.appendChild(chip);
      cursor = match.index + match[0].length;
    }

    if (cursor < text.data.length) {
      fragment.appendChild(doc.createTextNode(text.data.slice(cursor)));
    }
    text.parentNode?.replaceChild(fragment, text);
  }
}

/** Pink #hashtags in post HTML — text nodes only, after sanitize (never string mXSS). */
function linkHashtagsInDoc(doc: Document): void {
  if (!doc.body.textContent?.includes('#')) return;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const targets: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (!text.data.includes('#')) continue;
    if (text.parentElement?.closest('a, .text-hashtag, .text-blog-mention, .public-id-link')) continue;
    targets.push(text);
  }

  for (const text of targets) {
    const source = text.data;
    HASHTAG_IN_TEXT.lastIndex = 0;
    const fragment = doc.createDocumentFragment();
    let cursor = 0;
    let match: RegExpExecArray | null;
    let any = false;

    while ((match = HASHTAG_IN_TEXT.exec(source)) !== null) {
      const tag = match[2];
      const tokenStart = match.index + match[1].length;
      if (tag.length < 2 || tag.length > 30 || !HASHTAG_BODY.test(tag)) {
        HASHTAG_IN_TEXT.lastIndex = tokenStart + 1;
        continue;
      }
      any = true;
      if (tokenStart > cursor) {
        fragment.appendChild(doc.createTextNode(source.slice(cursor, tokenStart)));
      }
      const link = doc.createElement('a');
      link.className = 'text-hashtag';
      link.setAttribute('href', `/search?q=${encodeURIComponent(`#${tag}`)}`);
      link.textContent = `#${tag}`;
      fragment.appendChild(link);
      cursor = tokenStart + tag.length + 1;
    }

    if (!any) continue;
    if (cursor < source.length) {
      fragment.appendChild(doc.createTextNode(source.slice(cursor)));
    }
    text.parentNode?.replaceChild(fragment, text);
  }
}

/** Green &blog article mentions in post HTML — same DOM walk as hashtags. */
const BLOG_MENTION_IN_TEXT = /(^|[^A-Za-z0-9_&])&([A-Za-z0-9_][A-Za-z0-9_-]{0,79})\b/g;
const BLOG_MENTION_SLUG = /^[A-Za-z0-9_][A-Za-z0-9_-]{1,79}$/;

function linkBlogMentionsInDoc(doc: Document): void {
  if (!doc.body.textContent?.includes('&')) return;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const targets: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (!text.data.includes('&')) continue;
    if (text.parentElement?.closest('a, .text-hashtag, .text-blog-mention, .public-id-link')) continue;
    targets.push(text);
  }

  for (const text of targets) {
    const source = text.data;
    BLOG_MENTION_IN_TEXT.lastIndex = 0;
    const fragment = doc.createDocumentFragment();
    let cursor = 0;
    let match: RegExpExecArray | null;
    let any = false;

    while ((match = BLOG_MENTION_IN_TEXT.exec(source)) !== null) {
      const slug = match[2];
      const tokenStart = match.index + match[1].length;
      if (!BLOG_MENTION_SLUG.test(slug)) {
        BLOG_MENTION_IN_TEXT.lastIndex = tokenStart + 1;
        continue;
      }
      any = true;
      if (tokenStart > cursor) {
        fragment.appendChild(doc.createTextNode(source.slice(cursor, tokenStart)));
      }
      const link = doc.createElement('a');
      link.className = 'text-blog-mention';
      link.setAttribute('href', `/blog/${encodeURIComponent(slug)}`);
      link.setAttribute('title', slug.replace(/-/g, ' '));
      link.textContent = slug.replace(/-/g, ' ');
      fragment.appendChild(link);
      cursor = tokenStart + slug.length + 1;
    }

    if (!any) continue;
    if (cursor < source.length) {
      fragment.appendChild(doc.createTextNode(source.slice(cursor)));
    }
    text.parentNode?.replaceChild(fragment, text);
  }
}

export function sanitizeHtmlWithPublicIds(html: string): string {
  const safe = sanitizeHtml(html);
  if (!safe) return '';

  const doc = new DOMParser().parseFromString(safe, 'text/html');
  // Collect/replace on the parsed DOM only — attribute values stay unreachable.
  linkPublicIdsInDoc(doc);
  linkHashtagsInDoc(doc);
  linkBlogMentionsInDoc(doc);
  return doc.body.innerHTML;
}
