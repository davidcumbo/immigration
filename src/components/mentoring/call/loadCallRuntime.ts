/** A promise made once and shared by every caller — unless it fails, and then the next call makes it again. */
export function onceUntilFailure<T>(make: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    pending ??= make().catch((error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  };
}

/**
 * The call's own lazy chunk — the RealtimeKit SDK and the call screen — fetched once and shared
 * by the host that draws the call and the Join button that warms it. A fetch that fails (offline)
 * is forgotten, so the next attempt asks again instead of failing for the rest of the tab.
 */
export const loadCallRuntime = onceUntilFailure(() => import('./CallRuntime'));

let warmed = false;

/** The provider's API: the SDK's first requests and its room socket (wss://api.realtime.cloudflare.com/ws). */
export const REALTIME_API_ORIGIN = 'https://api.realtime.cloudflare.com';

/**
 * Everything a tap on Join needs, fetched while the button is on screen (the owner, 2026-10-17:
 * "logo que o usuário clicar em entrar na sessão, a sessão deve abrir já, deve ser ultra
 * rápido"): the session page's chunk, the call's chunk with the SDK, and a warm connection to
 * the provider (DNS and TLS done before the first request). Once per tab; never throws.
 */
export function prefetchCall(): void {
  if (warmed) return;
  warmed = true;
  const retryLater = () => {
    warmed = false;
  };
  void import('../../../pages/MentoringCallPage').catch(retryLater);
  void loadCallRuntime().catch(retryLater);
  if (typeof document === 'undefined' || document.querySelector(`link[rel="preconnect"][href="${REALTIME_API_ORIGIN}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = REALTIME_API_ORIGIN;
  // The SDK's requests carry a bearer token, no cookie: an anonymous connection is the one they reuse.
  link.crossOrigin = 'anonymous';
  document.head.appendChild(link);
}
