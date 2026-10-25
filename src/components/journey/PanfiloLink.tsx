import React from 'react';
import { Link } from 'react-router-dom';
import { safeExternalHref, safeHref } from '../../lib/safeUrl';

/**
 * A link inside one of Panfilo.ai's answers (react-markdown's `a`), the same in every Panfilo
 * chat. A platform page opens inside the app — no reload, the conversation stays where it was;
 * anything else opens in a new tab, and only when safeHref accepts it. Before the answer reached
 * the page, the server already turned every internal link that does not exist back into words
 * (worker/ai/turn.ts with src/lib/panfiloPlatform.ts keepKnownPlatformLinks).
 */
export function PanfiloLink({ href, children }: { href?: string; children?: React.ReactNode }) {
  const validated = safeHref(href, { allowRelative: true });
  // Blue alone marks a link in the chat, never an underline (owner, 2026-10-25); `no-underline` beats
  // the underline `.prose` gives every link.
  const className = 'text-accent font-semibold no-underline hover:opacity-80 transition-opacity';
  if (!validated) return <span className={className}>{children}</span>;
  if (validated.startsWith('/')) return <Link to={validated} className={className}>{children}</Link>;
  // Not a platform path, so only an http(s) address safeExternalHref accepts may open — in the
  // attribute itself, where the security gate (scripts/security-gate.mjs) can see it.
  return (
    <a href={safeExternalHref(href)} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}
