import { trustedCheckoutHref } from './trustedCheckout';

/**
 * The ONE way the browser leaves for a hosted checkout. The Worker already checks the URL before it
 * answers, and this checks it again: a response that was tampered with, cached wrongly or produced by
 * an older Worker must not be able to send a member anywhere the platform did not name
 * (`trustedCheckoutHref`, the host allowlist). It replaces the three divergent guards that each
 * accepted a different set of hosts. Shared with the Ads app, so it names no React, i18n or Supabase.
 *
 * `false` means the URL was refused and nothing happened: the caller shows its own start-failed text
 * and leaves every control usable. `assign` is a parameter so a test can see the destination.
 */
export function navigateToCheckout(url: unknown, assign: (href: string) => void = (href) => window.location.assign(href)): boolean {
  const href = trustedCheckoutHref(url);
  if (href === undefined) return false;
  assign(href);
  return true;
}
