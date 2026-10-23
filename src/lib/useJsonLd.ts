import { useEffect } from 'react';
import { serializeJsonLd } from './jobPostingSchema';

/**
 * Keeps one `<script type="application/ld+json">` block in the document head for as long as the
 * page that owns it is mounted — the structured data search engines read from the rendered page.
 * The block is a data block, never executed, so the strict script-src CSP does not apply to it;
 * its text is serialized with `<` escaped, so content can never close it. Null removes it.
 */
export function useJsonLd(id: string, data: Record<string, unknown> | null): void {
  useEffect(() => {
    if (typeof document === 'undefined' || !data) return undefined;
    const attribute = 'data-jsonld';
    const existing = document.head.querySelector<HTMLScriptElement>(`script[${attribute}="${id}"]`);
    const script = existing ?? document.createElement('script');
    script.type = 'application/ld+json';
    script.setAttribute(attribute, id);
    script.textContent = serializeJsonLd(data);
    if (!existing) document.head.appendChild(script);
    return () => { script.remove(); };
  }, [id, data]);
}
