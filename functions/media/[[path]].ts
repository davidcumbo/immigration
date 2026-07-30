/**
 * Pages -> Worker proxy for public R2 media (/media/*).
 *
 * The Worker owns the MEDIA (R2) binding, so every read goes through it.
 * See functions/api/[[path]].ts for why this is a Service Binding.
 */
interface Env {
  API: Fetcher;
}

export const onRequest: PagesFunction<Env> = ({ request, env }) => env.API.fetch(request);
