/**
 * While a route/root error screen already offers Atualizar, hide the top
 * "Nova versão" pill so the member is not looking at two update surfaces.
 */

type Listener = () => void;

let suppressed = false;
const listeners = new Set<Listener>();

export function setUpdateBannerSuppressed(next: boolean): void {
  if (suppressed === next) return;
  suppressed = next;
  listeners.forEach((listener) => listener());
}

export function isUpdateBannerSuppressed(): boolean {
  return suppressed;
}

export function subscribeUpdateBannerSuppressed(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test seam. */
export function resetUpdateBannerGateForTests(): void {
  suppressed = false;
  listeners.forEach((listener) => listener());
}
