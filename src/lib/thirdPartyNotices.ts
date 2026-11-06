import { platformUrl } from './platform';

/**
 * The open-source libraries the platform ships (Settings › Sobre › Bibliotecas de código aberto).
 * scripts/third-party-notices.mjs writes third-party.json into the site's build from
 * package.json; the app reads it from the site, the way it reads every other public file.
 */

export const THIRD_PARTY_NOTICES_PATH = '/third-party.json';

export interface ThirdPartyNotice {
  name: string;
  version: string;
  license: string;
  homepage?: string;
}

const text = (value: unknown, max: number): value is string => typeof value === 'string' && value.length > 0 && value.length <= max;

/** The file's packages, each checked field by field; null for anything else. */
export function parseNotices(payload: unknown): ThirdPartyNotice[] | null {
  const packages = (payload as { packages?: unknown } | null)?.packages;
  if (!Array.isArray(packages)) return null;
  const notices: ThirdPartyNotice[] = [];
  for (const entry of packages) {
    if (!entry || typeof entry !== 'object') return null;
    const { name, version, license, homepage } = entry as Record<string, unknown>;
    if (!text(name, 214) || !text(version, 64) || !text(license, 120)) return null;
    const notice: ThirdPartyNotice = { name, version, license };
    if (text(homepage, 2048) && /^https:\/\//.test(homepage)) notice.homepage = homepage;
    notices.push(notice);
  }
  return notices;
}

export async function fetchThirdPartyNotices(): Promise<ThirdPartyNotice[] | null> {
  try {
    const response = await fetch(platformUrl(THIRD_PARTY_NOTICES_PATH));
    if (!response.ok) return null;
    return parseNotices(await response.json().catch(() => null));
  } catch {
    return null;
  }
}
