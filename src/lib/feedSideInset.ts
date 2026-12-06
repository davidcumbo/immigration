/**
 * Home feed lateral inset for discovery rails and bordered non-post cards.
 *
 * Match the Notifications list card gutter (`NotificationsPage`):
 * - phone: list `px-1` (4px) around the period `ui-card`
 * - sm+: list `sm:px-4`, which Home already gets from the page shell
 *
 * Home's list cancels the page `px-1` so PostCard / Ad faces stay full-bleed;
 * discovery re-applies `px-1` / `mx-1` on phone only (`sm:px-0` / `sm:mx-0`)
 * so the outer edge lines up with notification cards on every width.
 */
export const FEED_SIDE_INSET_PX = 4;

/** Tailwind padding / margin: phone 4px, sm+ none (page `sm:px-4` already matches Notifications). */
export const FEED_SIDE_INSET_X = 'px-1 sm:px-0' as const;
export const FEED_SIDE_INSET_MX = 'mx-1 sm:mx-0' as const;

/** CSS padding shorthand for phone rails: `0 4px …`. */
export const feedSideInsetCss = (bottom = '0.25rem') => `0 ${FEED_SIDE_INSET_PX}px ${bottom}`;
