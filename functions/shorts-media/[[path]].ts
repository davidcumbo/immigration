/**
 * Pages -> Worker proxy for tokenized Shorts media (/shorts-media/*).
 *
 * Keep the request byte-for-byte intact: the backend Worker verifies the query-string
 * playback token and handles HTTP Range requests against R2 for browser seeking.
 */
interface Env {
  API: Fetcher;
}

export const onRequest: PagesFunction<Env> = ({ request, env }) => env.API.fetch(request);
