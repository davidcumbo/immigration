/**
 * Home feed lateral insets for discovery rails and bordered non-post cards.
 *
 * Home's list cancels the page `px-1` so PostCard / Ad faces stay full-bleed.
 * Discovery re-applies phone insets (`sm:*` clears when the page already has
 * `sm:px-4`).
 *
 * Two phone sizes (owner, 2026-12-06):
 * - {@link FEED_SIDE_INSET_*} — 4px, same as Notifications list wrapper `px-1`
 *   around the period `ui-card` (carousels: events, visitas, help, shorts…).
 * - {@link FEED_SUGGESTION_INSET_*} — 16px, same as Notifications page chrome
 *   `mx-4` (PageHeader / subtitle). Community + people suggestion rails use
 *   this so the cards are not nearly flush on the phone.
 */
export const FEED_SIDE_INSET_PX = 4;

/** Tailwind padding / margin: phone 4px, sm+ none. */
export const FEED_SIDE_INSET_X = 'px-1 sm:px-0' as const;
export const FEED_SIDE_INSET_MX = 'mx-1 sm:mx-0' as const;

/** Suggestion rails: phone 16px (= Notifications `mx-4`), sm+ none. */
export const FEED_SUGGESTION_INSET_PX = 16;
export const FEED_SUGGESTION_INSET_X = 'px-4 sm:px-0' as const;
export const FEED_SUGGESTION_INSET_MX = 'mx-4 sm:mx-0' as const;

/** CSS padding shorthand for phone rails: `0 4px …`. */
export const feedSideInsetCss = (bottom = '0.25rem') => `0 ${FEED_SIDE_INSET_PX}px ${bottom}`;
