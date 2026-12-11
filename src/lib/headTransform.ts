/**
 * The small, pure string tools that turn the built index.html into the static page of one URL:
 * shared by the country and institutional pages (written at build time) and the blog articles
 * (src/lib/blogPage.ts, written per request by functions/blog/[slug].ts).
 *
 * No React, no DOM: the Pages Function bundles this file, so it must stay light.
 */

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** `value` cut to at most `max` characters at a word boundary, with an ellipsis when it was cut. */
export function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

/** Replaces `pattern` in `html`, which must occur exactly once. */
export function replaceOnce(html: string, pattern: string | RegExp, replacement: string, label: string): string {
  const matches = typeof pattern === 'string'
    ? html.split(pattern).length - 1
    : (html.match(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`)) ?? []).length;
  if (matches !== 1) {
    throw new Error(`prerender: expected exactly one ${label} in index.html, found ${matches}`);
  }
  return html.replace(pattern, () => replacement);
}

/** Removes the home-page-only LCP shell before inserting another page's content. */
export function stripMarketingLcpShell(html: string): string {
  const shellStart = html.indexOf('<div id="marketing-lcp-shell"');
  if (shellStart === -1) return html;
  const rootStart = html.indexOf('<div id="root"></div>', shellStart);
  if (rootStart === -1) throw new Error('prerender: expected exactly one <div id="root"> in index.html, found 0');
  return html.slice(0, shellStart) + html.slice(rootStart);
}

export function setMeta(html: string, attribute: 'name' | 'property', key: string, value: string): string {
  const tag = new RegExp(`<meta ${attribute}="${key.replace(/[:.]/g, '\\$&')}" content="[^"]*" />`);
  return replaceOnce(html, tag, `<meta ${attribute}="${key}" content="${escapeHtml(value)}" />`, `<meta ${attribute}="${key}">`);
}

/** The layer's own rules; the article's rules are src/components/legal/legal.css. */
export const SEO_OVERLAY_CSS = [
  '#seo-static{position:fixed;inset:0;z-index:9998;overflow:auto;-webkit-overflow-scrolling:touch;background:var(--theme-background,#000);color:var(--theme-foreground,#fff);font-family:var(--font-sans,"Inter",ui-sans-serif,system-ui,sans-serif)}',
  'html[data-seo-hide] #seo-static{display:none}',
  '#seo-static .seo-topbar{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:1rem;padding:.75rem 1rem;border-bottom:1px solid var(--theme-border,#34353a);background:var(--theme-background,#000)}',
  '#seo-static .seo-brand{font-size:1.0625rem;font-weight:800;letter-spacing:.14em;color:var(--theme-foreground,#fff);text-decoration:none}',
  '#seo-static .seo-signin{padding:.375rem 1rem;border:1px solid var(--theme-border,#34353a);border-radius:999px;font-size:.875rem;font-weight:600;color:var(--theme-foreground,#fff);text-decoration:none}',
  '#seo-static .lp-wrap{padding:1.25rem 1rem 4rem}',
].join('');
