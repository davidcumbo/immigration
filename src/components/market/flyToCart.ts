/**
 * "Added to the cart": the product's picture leaps from its tile to the cart control in the bar,
 * which then pulses once. Web Animations API on a throwaway fixed element — no library, no
 * layout work on the page itself (only the ghost's transform/opacity animate), ~650 ms, and
 * nothing at all when the person asked for reduced motion (the cart still pulses softly).
 */
import { prefersReducedMotion } from '../../lib/reduceMotion';

export const MARKET_CART_CONTROL_ID = 'market-cart-control';

const FLIGHT_MS = 650;

function pulse(target: Element) {
  if (typeof target.animate !== 'function') return;
  target.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.18)', offset: 0.4 }, { transform: 'scale(1)' }],
    { duration: 320, easing: 'ease-out' },
  );
}

/** The picture's source URL, when the tile has one. */
function pictureOf(source: Element): string | null {
  const img = source instanceof HTMLImageElement ? source : source.querySelector('img');
  return img?.currentSrc || img?.src || null;
}

export function flyToCart(source: Element | null | undefined, target: Element | null = document.getElementById(MARKET_CART_CONTROL_ID)) {
  if (!source || !target || typeof document === 'undefined') return;
  if (typeof (source as HTMLElement).animate !== 'function') return;
  if (prefersReducedMotion()) {
    pulse(target);
    return;
  }
  const from = source.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  if (from.width === 0 || to.width === 0) {
    pulse(target);
    return;
  }

  const ghost = document.createElement('div');
  const picture = pictureOf(source);
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    borderRadius: '14px',
    background: picture ? `center / cover no-repeat url("${picture}")` : 'var(--color-surface-2, #131315)',
    boxShadow: '0 0 0 1px rgba(255, 255, 255, 0.12)',
    zIndex: '200',
    pointerEvents: 'none',
    willChange: 'transform, opacity',
  } as Partial<CSSStyleDeclaration>);
  ghost.setAttribute('aria-hidden', 'true');
  document.body.appendChild(ghost);

  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const scale = Math.max(0.1, Math.min(0.3, to.width / from.width));
  // An arc: up and towards the bar first, then into the control.
  const flight = ghost.animate(
    [
      { transform: 'translate(0, 0) scale(1)', opacity: 1 },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.55 - 36}px) scale(0.55)`, opacity: 0.95, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, opacity: 0.25 },
    ],
    { duration: FLIGHT_MS, easing: 'cubic-bezier(0.22, 0.8, 0.2, 1)', fill: 'forwards' },
  );
  const done = () => {
    ghost.remove();
    pulse(target);
  };
  flight.onfinish = done;
  flight.oncancel = () => ghost.remove();
  // Belt and braces: never leave a ghost behind if the animation never reports back.
  window.setTimeout(() => { if (ghost.isConnected) ghost.remove(); }, FLIGHT_MS + 500);
}
