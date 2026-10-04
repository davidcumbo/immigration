/**
 * Which product a hostname belongs to. Only the exact Ads hostnames select Ads and only the exact
 * Business hostnames select Business; everything else (apex, www, Pages previews, localhost) is
 * HIMMIH, as it always was. The value comes from
 * window.location.hostname — the name the browser actually loaded — never from anything a page
 * or a request could inject.
 */
export type Surface = 'social' | 'ads' | 'business';

export const ADS_HOSTNAME_LIST = ['ads.immitrip.com', 'ads.localhost'] as const;
export const BUSINESS_HOSTNAME_LIST = ['business.immitrip.com', 'business.localhost'] as const;
const ADS_HOSTNAMES = new Set<string>(ADS_HOSTNAME_LIST);
const BUSINESS_HOSTNAMES = new Set<string>(BUSINESS_HOSTNAME_LIST);

export function surfaceForHostname(hostname: string): Surface {
  const host = hostname.toLowerCase();
  if (ADS_HOSTNAMES.has(host)) return 'ads';
  if (BUSINESS_HOSTNAMES.has(host)) return 'business';
  return 'social';
}

export interface SurfaceLoaders {
  social(): Promise<unknown>;
  ads(): Promise<unknown>;
  business(): Promise<unknown>;
}

/** Loads exactly one surface. The other ones' module graphs are never requested. */
export function loadSurface(surface: Surface, loaders: SurfaceLoaders): Promise<unknown> {
  if (surface === 'ads') return loaders.ads();
  if (surface === 'business') return loaders.business();
  return loaders.social();
}
