import DOMPurify from 'dompurify';

// Post/business content is authored as HTML by the Tiptap rich-text editor, but stored
// as a plain string — nothing stops a direct API call (bypassing the editor UI) from
// writing arbitrary HTML into that field. Since content is rendered with
// dangerouslySetInnerHTML, unsanitized input is a stored-XSS vector. Sessions are kept
// in localStorage (see supabase.ts), so a successful injection would expose the raw
// auth token to any script running on the page — sanitize before every such render.
const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike',
  'ul', 'ol', 'li', 'blockquote', 'code', 'pre',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'table', 'thead', 'tbody', 'tr', 'th', 'td',
  'a', 'span', 'sub', 'sup',
];
const ALLOWED_ATTR = ['href', 'target', 'rel', 'class', 'data-public-id', 'colspan', 'rowspan'];

export function sanitizeHtml(html: string): string {
  if (!html) return '';
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
  });
}
