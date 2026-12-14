import { motionSprings, pageSpringFrames } from './motion';

const CARDS = '.ui-card, .biz-card, .ads-card, [data-motion-reveal]';
const BLOCKS = 'article, section, li, [role="listitem"], .grid > *, [class*="space-y-"] > *, [class*="divide-y"] > *, form > fieldset';
const CANDIDATES = `${CARDS}, ${BLOCKS}`;
const EXCLUDED = '[data-static-shell], [aria-busy="true"], [aria-hidden="true"], [role="dialog"], [aria-modal="true"], [data-motion-reveal="managed"], [data-motion="off"], nav, header, aside, .fixed, .sticky';
const OVERLAYS = '.fixed, .sticky, [role="dialog"], [aria-modal="true"]';

/** Animate a committed route, including lazy arrivals, without remounting its content. */
export function installPageSpring(element: HTMLElement): () => void {
  // The member's own "reduce motion" switch is the caller's to honour (PlatformMotion.tsx does):
  // this file is shared with the Business and Ads bundles, which follow the device only.
  const preference = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  if (preference?.matches || typeof element.animate !== 'function') return () => {};
  const animations: Animation[] = [];
  const animatedElements: HTMLElement[] = [];
  let started = false;
  const stop = () => {
    mutations.disconnect();
    animations.forEach(animation => animation.cancel());
  };
  const isLayer = (node: Element) => {
    if (node.matches(OVERLAYS)) return true;
    const position = getComputedStyle(node).position;
    return position === 'fixed' || position === 'sticky';
  };
  const layersIn = (node: Element) => [node, ...node.querySelectorAll('*')].filter(isLayer);
  const targets = () => {
    const layers = new Set(layersIn(element));
    const ancestors = new Set<Element>();
    for (const layer of layers) {
      let parent = layer.parentElement;
      while (parent && element.contains(parent)) { ancestors.add(parent); parent = parent.parentElement; }
    }
    const collect = (node: HTMLElement): HTMLElement[] => {
      if (layers.has(node) || node.style.display === 'none') return [];
      if (!ancestors.has(node)) return [node];
      return Array.from(node.children).flatMap(child => child instanceof HTMLElement ? collect(child) : []);
    };
    return collect(element);
  };
  const update = () => {
    if (started) return;
    const children = Array.from(element.children).filter(child => (child as HTMLElement).style.display !== 'none');
    // A page that opts out (`data-motion="off"`, e.g. the Shorts canvas) arrives in place:
    // its controls must be where the finger is going from the first frame.
    if (children.some(child => child.matches('[data-motion="off"]'))) { mutations.disconnect(); return; }
    if (!children.length || children.some(child => child.matches('[data-static-shell]') || child.querySelector('[data-static-shell="route"]'))) return;
    const content = targets();
    if (!content.length) return;
    started = true;
    for (const target of content) {
      animatedElements.push(target);
      // Cap at ~normal motion kit (0.3s) + spring settle — was 700ms and felt slow on tab switches.
      const animation = target.animate(pageSpringFrames(), { duration: 400, easing: 'linear' });
      animations.push(animation);
      animation.onfinish = () => {
        if (animations.every(item => item.playState === 'finished')) mutations.disconnect();
      };
    }
  };
  const mutations = new MutationObserver(records => {
    if (!started) { update(); return; }
    // Only inspect changed subtrees while the spring is running.
    for (const record of records) {
      const changed = record.type === 'attributes' ? [record.target] : Array.from(record.addedNodes);
      for (const node of changed) {
        if (!(node instanceof Element)) continue;
        const layers = record.type === 'attributes' ? (isLayer(node) ? [node] : []) : layersIn(node);
        if (layers.some(layer => animatedElements.some(target => target.contains(layer)))) { stop(); return; }
      }
    }
  });
  mutations.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'role', 'aria-modal'] });
  const onPreferenceChange = () => { if (preference?.matches) stop(); };
  preference?.addEventListener('change', onPreferenceChange);
  update();
  return () => { stop(); preference?.removeEventListener('change', onPreferenceChange); };
}

// Sample the feed's physical spring for native animation on every product surface.
// No framework dependency: Business and Ads keep their isolated application bundles.
export function scrollRevealFrames(): Keyframe[] {
  const { stiffness, damping, mass } = motionSprings.card;
  const decay = damping / (2 * mass);
  const frequency = Math.sqrt(stiffness / mass - decay * decay);
  return Array.from({ length: 49 }, (_, i) => {
    const t = i / 60;
    const remaining = i === 48 ? 0 : Math.exp(-decay * t)
      * (Math.cos(frequency * t) + decay / frequency * Math.sin(frequency * t));
    return { offset: i / 48, opacity: Math.min(1, Math.max(0, 1 - remaining)),
      translate: `0 ${22 * remaining}px`, scale: 1 - 0.015 * remaining };
  });
}

/** One observer for a whole surface. Nothing is hidden while waiting for JS or an observer. */
export function installViewportReveals(root: HTMLElement): () => void {
  if (typeof IntersectionObserver === 'undefined' || typeof Element.prototype.animate !== 'function') return () => {};

  const seen = new WeakSet<Element>();
  const pending = new Set<HTMLElement>();
  const animations = new Map<HTMLElement, Animation>();
  const added = new Set<Element>();
  let frame: number | undefined;

  const eligible = (card: HTMLElement) => {
    if (document.activeElement && card.contains(document.activeElement) && document.activeElement.matches('input, textarea, select, [contenteditable="true"]')) return false;
    if (card.closest(EXCLUDED) || card.parentElement?.closest(CARDS) || card.querySelector(`${OVERLAYS}, [data-motion-reveal="managed"]`)) return false;
    // Animate individual content blocks, never a whole grid plus all its children.
    if (!card.matches(CARDS) && card.querySelector(CANDIDATES)) return false;
    if (card.matches('input, select, textarea, option, svg, img, video, canvas')) return false;
    const style = getComputedStyle(card);
    return style.position !== 'fixed' && style.position !== 'sticky' && style.transform === 'none';
  };

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const card = entry.target as HTMLElement;
      if (!entry.isIntersecting || !root.contains(card)) continue;
      observer.unobserve(card);
      pending.delete(card);
      if (seen.has(card) || !eligible(card)) continue;
      seen.add(card);

      // Same lift, scale, opacity and spring physics as a feed card.
      const animation = card.animate(scrollRevealFrames(), { duration: 800, easing: 'linear' });
      animations.set(card, animation);
      animation.onfinish = () => animations.delete(card);
      animation.oncancel = () => animations.delete(card);
    }
  }, { threshold: 0.14 });

  const candidates = (node: Element, callback: (card: HTMLElement) => void) => {
    if (node.matches(CANDIDATES)) callback(node as HTMLElement);
    node.querySelectorAll<HTMLElement>(CANDIDATES).forEach(callback);
  };
  const scan = (node: Element) => candidates(node, (card) => {
    if (!root.contains(card) || seen.has(card) || pending.has(card) || !eligible(card)) return;
    pending.add(card);
    observer.observe(card);
  });
  scan(root);

  // Scan only inserted subtrees, batched per frame; typing and scroll do not scan the document.
  const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver((records) => {
    for (const record of records) {
      for (const removed of record.removedNodes) {
        if (!(removed instanceof Element)) continue;
        candidates(removed, (card) => {
          observer.unobserve(card);
          pending.delete(card);
          animations.get(card)?.cancel();
        });
      }
      for (const node of record.addedNodes) if (node instanceof Element) added.add(node);
    }
    // Opening a modal immediately releases both the translate and the temporary stacking context.
    animations.forEach((animation, card) => { if (card.querySelector(OVERLAYS)) animation.cancel(); });
    if (added.size && frame === undefined) frame = requestAnimationFrame(() => {
      frame = undefined;
      added.forEach(scan);
      added.clear();
    });
  });
  mutations?.observe(root, { childList: true, subtree: true });

  return () => {
    observer.disconnect();
    mutations?.disconnect();
    if (frame !== undefined) cancelAnimationFrame(frame);
    animations.forEach((animation) => animation.cancel());
    animations.clear();
    pending.clear();
    added.clear();
  };
}
