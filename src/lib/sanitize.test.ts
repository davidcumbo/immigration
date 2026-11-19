// @vitest-environment jsdom
/**
 * Security regression tests for the app's ONLY XSS defense.
 *
 * Why this file exists, beyond the obvious:
 *
 *  1. `dompurify` was for a long time not a declared dependency at all — it
 *     resolved only as an OPTIONAL transitive dependency of `jspdf`. An
 *     `npm ci --omit=optional`, or a jspdf release that dropped the optional
 *     dep, would have silently removed the sanitizer. It is now pinned in
 *     package.json, and this suite fails loudly if it ever goes missing or
 *     changes behaviour.
 *
 *  2. Post content is stored as raw HTML from the Tiptap editor and rendered
 *     with `dangerouslySetInnerHTML` (PostCard, PostSlideView, PostCoverView,
 *     PollDetailView). Nothing stops a direct PostgREST write — bypassing the
 *     editor UI entirely — from putting arbitrary HTML in that column, so the
 *     render path is the real trust boundary.
 *
 *  3. Supabase sessions live in localStorage, so a successful injection is
 *     account takeover, not a defacement.
 */
import { describe, it, expect } from 'vitest';
import { MAX_RICH_TEXT_INPUT_LENGTH, sanitizeHtml, sanitizeHtmlWithPublicIds } from './sanitize';

describe('sanitizeHtml — script execution vectors', () => {
  it('keeps text wrapped in divs inside list items', () => {
    const out = sanitizeHtml(
      '<ul><li><div>Primeiro texto do slide</div></li><li><div><strong>Segundo texto</strong></div></li></ul>'
    );

    const doc = new DOMParser().parseFromString(out, 'text/html');
    expect(doc.querySelectorAll('li')).toHaveLength(2);
    expect(doc.body.textContent).toContain('Primeiro texto do slide');
    expect(doc.body.textContent).toContain('Segundo texto');
  });
  it('strips <script> tags entirely', () => {
    const out = sanitizeHtml('<p>hi</p><script>alert(1)</script>');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('alert(1)');
    expect(out).toContain('<p>hi</p>');
  });

  it('strips attacker-controlled classes and inline presentation', () => {
    const out = sanitizeHtml(
      '<p class="fixed inset-0 z-[99999] opacity-0" style="position:fixed">text</p>'
    );
    expect(out).toBe('<p>text</p>');
  });
  it('strips inline event handlers', () => {
    for (const attr of ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onanimationstart']) {
      const out = sanitizeHtml(`<p ${attr}="alert(1)">text</p>`);
      expect(out.toLowerCase()).not.toContain(attr);
      expect(out).not.toContain('alert(1)');
    }
  });

  it('strips <img> entirely (not in the allowlist) and with it the onerror classic', () => {
    const out = sanitizeHtml('<img src=x onerror=alert(1)>');
    expect(out).not.toContain('<img');
    expect(out).not.toContain('onerror');
  });

  it('strips javascript: and data: URL schemes on links', () => {
    for (const href of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      // tab/newline obfuscation inside the scheme
      'java\tscript:alert(1)',
      'java\nscript:alert(1)',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    ]) {
      const out = sanitizeHtml(`<a href="${href}">click</a>`);
      expect(out.toLowerCase()).not.toContain('javascript:');
      expect(out.toLowerCase()).not.toContain('data:text/html');
    }
  });

  it('removes credentials, controls and oversized values from user links', () => {
    const hrefs = [
      'https://admin:secret@example.com/path',
      'java' + String.fromCharCode(0x202e) + 'script:alert(1)',
      'https://example.com/' + 'a'.repeat(2050),
      '//evil.example/path',
    ];
    for (const href of hrefs) {
      const html = '<a href="' + href + '">click</a>';
      const doc = new DOMParser().parseFromString(sanitizeHtml(html), 'text/html');
      expect(doc.querySelector('a')?.hasAttribute('href')).toBe(false);
    }
  });

  it('REGRESSION: a link that looks internal but the URL parser sends off-site loses its href', () => {
    // The parser drops tab, LF and CR anywhere in a URL and reads "\" as "/" on http(s) pages, so each of these
    // starts with a single "/" in the markup and still opens //evil.example.
    const page = 'https://immitrip.com/posts/1';
    for (const href of ['/\\evil.example', '/&#9;/evil.example', '/&#10;/evil.example', '/&#13;/evil.example', '/\\/evil.example', '\\\\evil.example']) {
      const out = sanitizeHtml(`<p><a href="${href}">perfil</a></p>`);
      const anchor = new DOMParser().parseFromString(out, 'text/html').querySelector('a')!;
      expect(anchor.hasAttribute('href'), href).toBe(false);
      expect(anchor.hasAttribute('target'), href).toBe(false);
      expect(anchor.textContent).toBe('perfil');
      // Belt and braces: whatever is left can never resolve to another site.
      const kept = anchor.getAttribute('href');
      if (kept !== null) expect(new URL(kept, page).origin).toBe('https://immitrip.com');
    }
  });

  it('keeps the internal links the editor writes, which stay on this site', () => {
    for (const href of ['/u/ana', '/posts/1?tab=comments', '#section', '?page=2', './next', '../up']) {
      const out = sanitizeHtml(`<a href="${href}">x</a>`);
      const anchor = new DOMParser().parseFromString(out, 'text/html').querySelector('a')!;
      expect(anchor.getAttribute('href'), href).toBe(href);
      expect(anchor.hasAttribute('target'), href).toBe(false);
    }
  });

  it('bounds hostile text size before parsing', () => {
    const input = '<p>' + 'a'.repeat(MAX_RICH_TEXT_INPUT_LENGTH * 2) + '</p><script>alert(1)</script>';
    const out = sanitizeHtml(input);
    expect(out.length).toBeLessThanOrEqual(MAX_RICH_TEXT_INPUT_LENGTH + 20);
    expect(out).not.toContain('<script');
    expect(out).not.toContain('alert(1)');
  });
  it('strips <svg>, <iframe>, <object>, <embed>, <form>, <style> and <base>', () => {
    for (const tag of ['svg', 'iframe', 'object', 'embed', 'form', 'style', 'base']) {
      const out = sanitizeHtml(`<${tag}>payload</${tag}>`);
      expect(out).not.toContain(`<${tag}`);
    }
  });

  it('neutralises the <svg><animate> href-smuggling vector', () => {
    const out = sanitizeHtml('<svg><animate onbegin=alert(1) attributeName=x dur=1s>');
    expect(out).not.toContain('onbegin');
    expect(out).not.toContain('<animate');
  });

  it('does not resurrect markup through nested/broken tags (mXSS shapes)', () => {
    for (const payload of [
      '<scr<script>ipt>alert(1)</scr</script>ipt>',
      '<div><p></div><script>alert(1)</script>',
      '<noscript><p title="</noscript><script>alert(1)</script>">',
    ]) {
      const out = sanitizeHtml(payload);
      expect(out).not.toContain('<script');
    }
  });
});

describe('sanitizeHtml — legitimate editor output survives', () => {
  it('keeps the formatting tags the Tiptap editor produces', () => {
    const rich =
      '<h2>Title</h2><p><strong>bold</strong> <em>italic</em> <u>under</u> <s>strike</s></p>' +
      '<ul><li>one</li></ul><ol><li>two</li></ol><blockquote>quote</blockquote>' +
      '<pre><code>code</code></pre><p><sub>a</sub><sup>b</sup></p>';
    const out = sanitizeHtml(rich);
    for (const tag of ['h2', 'strong', 'em', 'u', 's', 'ul', 'li', 'ol', 'blockquote', 'pre', 'code', 'sub', 'sup']) {
      expect(out).toContain(`<${tag}>`);
    }
  });

  it('keeps tables with colspan/rowspan', () => {
    const out = sanitizeHtml('<table><tbody><tr><td colspan="2" rowspan="3">cell</td></tr></tbody></table>');
    expect(out).toContain('<table>');
    expect(out).toContain('colspan="2"');
    expect(out).toContain('rowspan="3"');
  });

  it('keeps safe links and the class/data-public-id hooks the UI relies on', () => {
    const out = sanitizeHtmlWithPublicIds(
      '<a href="https://example.com" target="_blank" rel="noopener">x</a>' +
        '<strong class="public-id-link" data-public-id="EDXIMMIG-USR-A1B2">EDXIMMIG-USR-A1B2</strong>'
    );
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="nofollow ugc noopener noreferrer"');
    expect(out).toContain('class="public-id-link ');
    expect(out).toContain('data-public-id="EDXIMMIG-USR-A1B2"');
  });

  it('handles empty and nullish input without throwing', () => {
    expect(sanitizeHtml('')).toBe('');
    expect(sanitizeHtml(undefined as unknown as string)).toBe('');
    expect(sanitizeHtml(null as unknown as string)).toBe('');
  });
});

describe('sanitizeHtmlWithPublicIds — public ID chips', () => {
  const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

  it('wraps a public ID found in ordinary text', () => {
    const out = sanitizeHtmlWithPublicIds('<p>Contact EDXIMMIG-USR-A1B2 today</p>');
    const chip = parse(out).querySelector('.public-id-link');
    expect(chip).not.toBeNull();
    expect(chip!.getAttribute('data-public-id')).toBe('EDXIMMIG-USR-A1B2');
    expect(chip!.textContent).toBe('EDXIMMIG-USR-A1B2');
    expect(parse(out).body.textContent).toBe('Contact EDXIMMIG-USR-A1B2 today');
  });

  it('wraps every occurrence and preserves the surrounding text exactly', () => {
    const out = sanitizeHtmlWithPublicIds('<p>A EDXIMMIG-USR-AA B EDXIMMIG-USR-BB C</p>');
    expect(parse(out).querySelectorAll('.public-id-link')).toHaveLength(2);
    expect(parse(out).body.textContent).toBe('A EDXIMMIG-USR-AA B EDXIMMIG-USR-BB C');
  });

  it('REGRESSION: a public ID inside an href does not break out of the attribute', () => {
    // The old string-level .replace() turned this into
    //   <a href="https://x.test/EDXIMMIG-USR-A1<strong class="public-id-link …
    // which terminated the href early and re-parsed the template as attributes on <a>.
    const out = sanitizeHtmlWithPublicIds('<a href="https://x.test/EDXIMMIG-USR-A1">link</a>');
    const anchor = parse(out).querySelector('a')!;
    expect(anchor.getAttribute('href')).toBe('https://x.test/EDXIMMIG-USR-A1');
    // No chip was injected into the attribute, and no stray attributes appeared.
    expect(anchor.querySelector('.public-id-link')).toBeNull();
    expect(anchor.getAttributeNames().sort()).toEqual(['href', 'rel', 'target']);
    expect(anchor.getAttribute('rel')).toBe('nofollow ugc noopener noreferrer');
    expect(anchor.getAttribute('target')).toBe('_blank');
    expect(anchor.textContent).toBe('link');
  });

  it('REGRESSION: attacker text after an in-attribute ID cannot become an attribute', () => {
    const out = sanitizeHtmlWithPublicIds(
      '<a href="a EDXIMMIG-USR-A x onmouseover=alert(1) y EDXIMMIG-USR-B z">t</a>'
    );
    const anchor = parse(out).querySelector('a')!;
    // The malformed href is removed entirely, and its attacker-controlled text
    // never becomes a real attribute or a public-ID chip.
    expect(anchor.getAttributeNames()).toEqual([]);
    expect(anchor.getAttribute('href')).toBeNull();
    expect(anchor.querySelector('.public-id-link')).toBeNull();
  });
  it('still strips scripts when a public ID is present', () => {
    const out = sanitizeHtmlWithPublicIds('<p>EDXIMMIG-USR-A1</p><script>alert(1)</script>');
    expect(out).not.toContain('<script');
    expect(parse(out).querySelector('.public-id-link')).not.toBeNull();
  });

  it('does not nest a chip inside an existing chip', () => {
    const out = sanitizeHtmlWithPublicIds(
      '<strong class="public-id-link" data-public-id="EDXIMMIG-USR-A1">EDXIMMIG-USR-A1</strong>'
    );
    expect(parse(out).querySelectorAll('.public-id-link')).toHaveLength(1);
  });

  it('is a plain sanitize when no public ID or hashtag is present', () => {
    const input = '<p>hello <strong>world</strong></p>';
    expect(sanitizeHtmlWithPublicIds(input)).toBe(sanitizeHtml(input));
  });

  it('paints #hashtags pink after sanitize (text nodes only)', () => {
    const out = sanitizeHtmlWithPublicIds('<p>Vamos a #Portugal em #2026</p>');
    const tags = parse(out).querySelectorAll('a.text-hashtag');
    expect(tags).toHaveLength(2);
    expect(tags[0].textContent).toBe('#Portugal');
    expect(tags[0].getAttribute('href')).toBe(`/search?q=${encodeURIComponent('#Portugal')}`);
  });

  it('does not rewrite a # inside an existing anchor href or label', () => {
    const out = sanitizeHtmlWithPublicIds('<a href="https://x.test/#frag">see #frag</a>');
    const anchor = parse(out).querySelector('a');
    expect(anchor?.getAttribute('href')).toBe('https://x.test/#frag');
    expect(anchor?.querySelector('.text-hashtag')).toBeNull();
  });
});
