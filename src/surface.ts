/**
 * Which product a hostname belongs to. Only the exact Ads hostnames select Ads; everything
 * else (apex, www, Pages previews, localhost) is HIMMIH, as it always was. The value comes from
 * window.location.hostname — the name the browser actually loaded — never from anything a page
 * or a request could inject.
 */
export type Surface = 'social' | 'ads';

export const ADS_HOSTNAME_LIST = ['ads.immitrip.com', 'ads.localhost'] as const;
const ADS_HOSTNAMES = new Set<string>(ADS_HOSTNAME_LIST);

export function surfaceForHostname(hostname: string): Surface {
  return ADS_HOSTNAMES.has(hostname.toLowerCase()) ? 'ads' : 'social';
}

export interface SurfaceLoaders {
  social(): Promise<unknown>;
  ads(): Promise<unknown>;
}

/** Loads exactly one surface. The other one's module graph is never requested. */
export function loadSurface(surface: Surface, loaders: SurfaceLoaders): Promise<unknown> {
  return surface === 'ads' ? loaders.ads() : loaders.social();
}
