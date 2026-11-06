import { safeHttpsHref } from './safeUrl';

/**
 * The hosts a hosted checkout (or a customer's subscription page) may live on — the ONE place the
 * platform says where a card payment may send a person. The Worker checks a URL with it before
 * returning one to the browser, and the browser checks it again before navigating; both import this
 * file, which carries no DOM or Worker name for that reason.
 *
 * HandyPay "decides where each session is hosted so card payments always work": some checkouts are
 * HandyPay's own pages, some are Stripe's (HandyPay runs on Stripe), and no document says which host
 * either uses. This list is therefore an allowlist to REFINE FROM OBSERVATION — read the `url` of a
 * session created with a test key, then with a live key, and add what is really served; until then
 * a URL on any other host is refused (fail closed) rather than followed.
 */
export const TRUSTED_CHECKOUT_HOSTS = ['checkout.handypay.me', 'checkout.stripe.com', 'buy.stripe.com'] as const;

const TRUSTED_HOSTS: ReadonlySet<string> = new Set<string>(TRUSTED_CHECKOUT_HOSTS);

/** What stands between `https://` and the first `/`, `?` or `#`, exactly as written — userinfo, host and port. */
const AUTHORITY = /^https:\/\/([^/?#]*)/;

/**
 * The URL to send a person to, or undefined. `safeHttpsHref` does the generic work (https only, no
 * userinfo, no control or bidirectional characters, no backslash, at most 2 048 characters, a URL the
 * platform's own parser accepts); on top of that the AUTHORITY AS WRITTEN must be exactly one of
 * TRUSTED_CHECKOUT_HOSTS — compared as a string, not after parsing, because parsing is where the
 * tricks live:
 *
 *   https://checkout.handypay.me@evil.com/         userinfo: the host is evil.com
 *   https://checkout.handypay.me:443/              an explicit port, even the default one
 *   https://checkout.handypay.me./                 a trailing dot
 *   https://checkout.handypay.me.evil.com/         a look-alike suffix
 *   https://evilcheckout.handypay.me/              a look-alike prefix
 *   https://CHECKOUT.handypay.me/, HTTPS://…       case: a host is lower case, a scheme is `https` as written
 *   //checkout.handypay.me/, http://…, javascript: not https
 *
 * Whitespace anywhere is refused too: some parsers strip tabs and line breaks from the middle of a
 * URL, so what was checked would not be what is followed.
 */
export function trustedCheckoutHref(value: unknown): string | undefined {
  if (typeof value !== 'string' || /\s/u.test(value)) return undefined;
  const authority = AUTHORITY.exec(value)?.[1];
  if (authority === undefined || !TRUSTED_HOSTS.has(authority)) return undefined;
  return safeHttpsHref(value);
}
