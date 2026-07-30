/**
 * Pages -> Worker proxy for signed private R2 objects (/private/*).
 *
 * Signature verification happens in the Worker (it holds SIGNING_SECRET), so this
 * function must not inspect or rewrite the request — it forwards it verbatim.
 */
interface Env {
  API: Fetcher;
}

export const onRequest: PagesFunction<Env> = ({ request, env }) => env.API.fetch(request);
