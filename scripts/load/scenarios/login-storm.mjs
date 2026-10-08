/**
 * Everyone signing in at once: every request carries a token the Worker has NEVER seen, so the
 * per-token auth cache (60 s, 500 entries) cannot help and each request forces one remote
 * GET /auth/v1/user. The route itself is the cheapest authenticated read (the cached sidebar), so
 * what this measures is the authentication path alone.
 */
export const name = 'login-storm';
export const description = 'Fresh token on every request → forces GET /auth/v1/user each time (1 login per action)';
export const unit = Object.freeze({ label: 'login', perAction: 1 });

/** @param {import('../gen.mjs').ScenarioContext} ctx */
export async function action(ctx) {
  const token = ctx.mintFreshToken();
  await ctx.fetch('/api/home/sidebar', {}, { token });
}
