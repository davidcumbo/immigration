import DOMPurify from 'dompurify';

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

const ALLOWED_ATTR = ['href', 'target', 'rel', 'class', 'data-public-id', 'colspan', 'rowspan'];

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
  'spellcheck', 'translate', 'data-*',  // data-* blocked except explicit allowlist
];

/**
 * Sanitizes HTML using DOMPurify with a strict allowlist and URI filtering.
 * Blocks javascript:, data:, vbscript: and other dangerous URI schemes.
 */
export function sanitizeHtml(html: string): string {
  if (!html) return '';
  
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,           // We explicitly allow data-public-id via ALLOWED_ATTR
    FORBID_TAGS,
    FORBID_ATTR,
    // Only allow http:, https:, mailto:, tel: — block javascript:, data:, vbscript:, etc.
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|[^a-z]|$)/i,
    // Strip forbidden tags entirely, don't leave their text content

    // Return string, not DOM nodes
    RETURN_DOM: false,
    RETURN_DOM_FRAGMENT: false,
    // Enforce attribute values are safe

  });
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
export function sanitizeHtmlWithPublicIds(html: string): string {
  const safe = sanitizeHtml(html);
  if (!safe.includes(PUBLIC_ID_MARKER)) return safe;

  const doc = new DOMParser().parseFromString(safe, 'text/html');
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);

  // Collect first: replacing nodes while the walker is mid-traversal is undefined.
  const targets: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    if (!text.data.includes(PUBLIC_ID_MARKER)) continue;
    // Content that already carries a chip (e.g. re-saved from the editor) is left as-is
    // rather than nested inside a second one.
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

  return doc.body.innerHTML;
}
