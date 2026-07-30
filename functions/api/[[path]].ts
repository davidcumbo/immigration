/**
 * Pages -> Worker proxy for the API surface.
 *
 *   React (Pages)  ->  fetch('/api/...')  ->  this function  ->  Worker  ->  Supabase
 *
 * The frontend calls the API with *relative* paths (see src/lib/aiClient.ts,
 * creditsClient.ts, storage.ts). Forwarding over a Service Binding keeps those calls
 * same-origin, so none of them need changing and no CORS layer is required.
 *
 * A Service Binding is an internal, zero-latency call between the two deployments —
 * the request never leaves Cloudflare's network and the Worker's own URL doesn't
 * have to be public for this to work.
 */
interface Env {
  /** Service binding to the backend Worker (see wrangler.pages.jsonc). */
  API: Fetcher;
}

export const onRequest: PagesFunction<Env> = ({ request, env }) => env.API.fetch(request);
