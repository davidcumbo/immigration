/** Same character set enforced by the DB (posts.background_id, turismo_posts.background_id)
 *  and by scripts/canvas/lib.mjs's CANVAS_ID_PATTERN — keep all three in sync by hand. */
export const CANVAS_ID_PATTERN = /^[a-z0-9-]{1,40}$/;
