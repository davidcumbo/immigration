/**
 * Demote the static marketing LCP shell after PublicLanding paints.
 * The shell stays in the DOM (photos remain the LCP element) so React mount
 * does not reset LCP to JS-boot time. Pointer-events off; sits under the
 * interactive landing. PublicLanding hides its duplicate collage photos while
 * the shell is present (see `marketingLcpShellPresent`).
 */
export function marketingLcpShellPresent(): boolean {
  return typeof document !== 'undefined' && !!document.getElementById('marketing-lcp-shell');
}

export function dismissMarketingLcp(): void {
  if (typeof document === 'undefined') return;
  const shell = document.getElementById('marketing-lcp-shell');
  if (!shell) return;
  document.documentElement.removeAttribute('data-marketing-lcp');
  document.documentElement.setAttribute('data-marketing-lcp-settled', '1');
  shell.setAttribute('data-settled', '1');
  shell.style.zIndex = '0';
  shell.style.pointerEvents = 'none';
}

/** Drop the shell entirely when leaving the join screen. */
export function removeMarketingLcp(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.removeAttribute('data-marketing-lcp');
  document.documentElement.removeAttribute('data-marketing-lcp-settled');
  document.getElementById('marketing-lcp-shell')?.remove();
}
