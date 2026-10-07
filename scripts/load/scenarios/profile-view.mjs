/**
 * Visiting someone else's profile: GET /api/profile/view?id=<fixture profile>.
 *
 * Per request (worker/index.ts handleProfileView): session confirmation, one users_are_blocked
 * RPC (the viewer is never the profile owner here), then the cached payload — a miss is one
 * get_cached_profile_view RPC per profile per 5 minutes.
 */
import { FIXTURE_PROFILE_ID } from '../fixtures.mjs';

export const name = 'profile-view';
export const description = `Someone else's profile: GET /api/profile/view?id=${FIXTURE_PROFILE_ID.slice(0, 8)}… (1 profile view per action)`;
export const unit = Object.freeze({ label: 'profile view', perAction: 1 });

/** @param {import('../gen.mjs').ScenarioContext} ctx */
export async function action(ctx) {
  await ctx.fetch(`/api/profile/view?id=${FIXTURE_PROFILE_ID}`);
}
