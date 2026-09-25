/**
 * Before the Ads entry existed, ads.immitrip.com could be served HIMMIH's social app, which
 * registers /sw.js and caches its shell. Ads Manager never uses a Service Worker, so any
 * registration or HIMMIH cache found here is stale. Registrations and Cache Storage are
 * per-origin: this only ever touches the Ads host, never HIMMIH's PWA on immitrip.com.
 */
export async function removeStaleSocialWorker(): Promise<void> {
  try {
    const registrations = await navigator.serviceWorker?.getRegistrations?.() ?? [];
    await Promise.all(registrations.map((registration) => registration.unregister()));
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      await Promise.all(names.filter((name) => name.startsWith('immitrip-')).map((name) => caches.delete(name)));
    }
  } catch {
    // Storage blocked or unavailable: nothing to clean up.
  }
}
