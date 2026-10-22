/**
 * HIMMIH's public site. The staff console (src/console) lives on its own, unpublished hostname
 * and serves no public page, so a staff screen links to a member's profile, a post or an article
 * HERE, in a new tab — never as a path on the console itself.
 *
 * Render the result through src/lib/safeUrl.ts (`safeExternalHref` for an href) or
 * src/lib/openSafeExternalUrl.ts (for window.open) with rel="noopener noreferrer": the console's
 * address must never travel in a Referer header or be reachable through window.opener.
 */
export const PUBLIC_SITE_ORIGIN = 'https://immitrip.com';

/** The public URL of a site path such as `/profile/<id>`. */
export function publicSiteUrl(path: string): string {
  if (!path.startsWith('/') || path.startsWith('//')) throw new Error(`publicSiteUrl takes a site path, got ${path}`);
  return `${PUBLIC_SITE_ORIGIN}${path}`;
}
