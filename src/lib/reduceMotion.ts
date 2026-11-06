/**
 * "Reduce motion", the member's own switch (Settings › Acessibilidade), next to the one the
 * operating system has. Either one calms the platform: the page spring, the viewport reveals,
 * the motion library's transitions (PlatformMotion.tsx) and every CSS animation and transition
 * (styles/platformMotion.css, through `data-reduce-motion` on <html>).
 *
 * Kept on this device only (localStorage): it is a property of the screen the person is looking
 * at, like the phone's own setting, not of the account. Every read and write tolerates a storage
 * that is missing or refuses (a private window, a WebView with site data cleared).
 */

const STORAGE_KEY = 'reduce-motion';
const QUERY = '(prefers-reduced-motion: reduce)';
const listeners = new Set<() => void>();

/** The member's own switch, as this device remembers it. */
export function reduceMotionChosen(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/** The operating system's preference, when the browser can say. */
export function systemPrefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches;
}

/** Whether motion should be reduced now: the system's preference or the member's switch. */
export function prefersReducedMotion(): boolean {
  return systemPrefersReducedMotion() || reduceMotionChosen();
}

function apply(on: boolean): void {
  if (typeof document === 'undefined') return;
  if (on) document.documentElement.dataset.reduceMotion = 'true';
  else delete document.documentElement.dataset.reduceMotion;
}

/** Puts the remembered choice on <html> — once, when the platform starts. */
export function applyStoredReduceMotion(): void {
  apply(reduceMotionChosen());
}

export function setReduceMotion(on: boolean): void {
  try {
    if (on) localStorage.setItem(STORAGE_KEY, 'true');
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* no storage: the choice still applies to this page */
  }
  apply(on);
  for (const listener of listeners) listener();
}

/** Told whenever the member's switch changes (the system's own changes come through matchMedia). */
export function subscribeReduceMotion(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
