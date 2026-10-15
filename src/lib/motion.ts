/** Shared visual timing; durations are in seconds for Motion. */
export const motionDurations = { fast: 0.18, normal: 0.3, slow: 0.52 } as const;

// Damped springs settle quickly, with only a restrained sense of weight.
export const motionSprings = {
  page: { type: 'spring', stiffness: 340, damping: 30, mass: 0.9 },
  card: { type: 'spring', stiffness: 300, damping: 28, mass: 0.85 },
  panel: { type: 'spring', stiffness: 360, damping: 31, mass: 0.9 },
  control: { type: 'spring', stiffness: 460, damping: 32, mass: 0.7 },
} as const;

export const motionEase = 'cubic-bezier(0.16, 1, 0.3, 1)';

/** Native keyframes sampled from the page spring; no framework or product imports. */
export function pageSpringFrames(): Keyframe[] {
  const { stiffness, damping, mass } = motionSprings.page;
  const decay = damping / (2 * mass);
  const frequency = Math.sqrt(stiffness / mass - decay * decay);
  return Array.from({ length: 43 }, (_, i) => {
    const t = i / 60;
    const remaining = i === 42 ? 0 : Math.exp(-decay * t)
      * (Math.cos(frequency * t) + decay / frequency * Math.sin(frequency * t));
    return { offset: i / 42, opacity: Math.min(1, 1 - 0.4 * remaining),
      translate: `0 ${24 * remaining}px`, scale: 1 - 0.012 * remaining, transformOrigin: '50% 0%' };
  });
}
