/**
 * Pages -> Worker proxy for tokenized story video (/story-media/*).
 *
 * Identical in shape to the Shorts proxy next door, and for the same reason: the request
 * must reach the backend Worker byte-for-byte, because that is where the query-string
 * playback token is verified and where HTTP Range requests are answered against R2 so a
 * browser can seek.
 */
interface Env {
  API: Fetcher;
}

export const onRequest: PagesFunction<Env> = ({ request, env }) => env.API.fetch(request);
