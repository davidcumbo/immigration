/**
 * Home feed lateral inset for discovery rails and bordered non-post cards.
 *
 * PostCard's media face is full-bleed in the list (`HOME_FEED_LAYOUT.list` cancels
 * the page `px-1`). Its *content* padding is 14px — the same token as `--ui-radius`.
 * Carousels and bordered discovery cards that sit flush at x=0 look stuck to the
 * phone edge; they use this inset so the first card / card box lines up with that
 * PostCard content edge.
 */
export const FEED_SIDE_INSET_PX = 14;

/** Tailwind / class form for padding or margin on either side. */
export const FEED_SIDE_INSET_X = 'px-[14px]' as const;
export const FEED_SIDE_INSET_MX = 'mx-[14px]' as const;

/** CSS padding shorthand: `0 14px …`. */
export const feedSideInsetCss = (bottom = '0.25rem') => `0 ${FEED_SIDE_INSET_PX}px ${bottom}`;
