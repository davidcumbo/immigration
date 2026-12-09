/**
 * Platform release identity shown in Settings (muted footer) and kept in step
 * with package.json / PLATFORM_VERSION.md. Injected at build time via Vite
 * `define` (__APP_VERSION__, __BUILD_ID__).
 */

export const PLATFORM_NAME = 'HIMMIH';
export const PLATFORM_VERSION =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '1.0.47';

/** YYYY-MM-DD from the build stamp, or the raw stamp if it is not a number. */
export function platformBuildDate(): string {
  const raw = typeof __BUILD_ID__ !== 'undefined' ? __BUILD_ID__ : '';
  const ms = Number(raw);
  if (!Number.isFinite(ms) || ms <= 0) return raw || 'dev';
  return new Date(ms).toISOString().slice(0, 10);
}

export type PlatformLocale = 'en' | 'pt' | 'fr' | 'es';

export function platformVersionCopy(lang: PlatformLocale, productLine?: string) {
  const year = new Date().getFullYear();
  const release =
    lang === 'pt' ? 'Open-stable lists — Profile, Messages, Notifications, Comments, Org'
      : lang === 'fr' ? 'Open-stable lists — Profile, Messages, Notifications, Comments, Org'
        : lang === 'es' ? 'Open-stable lists — Profile, Messages, Notifications, Comments, Org'
          : 'Open-stable lists — Profile, Messages, Notifications, Comments, Org';
  const version =
    lang === 'pt' ? `Versão ${PLATFORM_VERSION}`
      : lang === 'fr' ? `Version ${PLATFORM_VERSION}`
        : lang === 'es' ? `Versión ${PLATFORM_VERSION}`
          : `Version ${PLATFORM_VERSION}`;
  const build =
    lang === 'pt' ? `Compilação ${platformBuildDate()}`
      : lang === 'fr' ? `Compilation ${platformBuildDate()}`
        : lang === 'es' ? `Compilación ${platformBuildDate()}`
          : `Build ${platformBuildDate()}`;
  const brand = productLine ? `${PLATFORM_NAME} · ${productLine}` : PLATFORM_NAME;
  return {
    brand,
    version,
    release,
    build,
    copyright: `© ${year} ${PLATFORM_NAME}`,
  };
}
