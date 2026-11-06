#!/usr/bin/env node
/**
 * Local receiver for the HandyPay sandbox webhook (docs/runbooks/handypay.md, "Sandbox contract run").
 * It settles which events arrive, when, and what shape their `data` has, without a Worker, a database
 * or a stored byte.
 *
 *   HANDYPAY_TEST_WEBHOOK_SECRET=... npx tsx scripts/handypay-capture.mjs [--port 8787]
 *
 * Expose the port through a tunnel you start yourself, then register the tunnel URL as a TEST
 * endpoint with `handypay-smoke.mjs contract --register-endpoint <tunnel url> --show-values`; that
 * command shows the signing secret to set above.
 *
 * For each delivery it prints the time, the header NAMES, the event type and the shape fingerprint
 * (worker/billing/payments/shape.ts: paths and value types, never a value), and answers 200. A body
 * whose signature does not verify under the secret is answered 401 and counted, nothing else of it is
 * printed. Nothing is stored and the secret is never printed. It listens on 127.0.0.1 only.
 */
import { realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { WEBHOOK_SECRET_VARIABLE } from './handypay-smoke.mjs';

export const DEFAULT_PORT = 8787;
/** The largest delivery the receiver reads. Real events are a few kilobytes; the foundation's limit for HandyPay answers is the same 1 MiB. */
export const MAX_BODY_BYTES = 1024 * 1024;
const MIN_SECRET_LENGTH = 16;
const EVENT_NAME = /^[a-z_.]{1,60}$/;
const HEADER_NAME = /^[A-Za-z0-9-]{1,60}$/;

/** What a delivery is allowed to say about itself: the names of its headers, never their values. */
function headerNamesLine(names) {
  return names.map((name) => (HEADER_NAME.test(name) ? name.toLowerCase() : '?')).join(', ');
}

/**
 * The delivery logic with nothing attached to a socket: `{ method, headerNames, signature, body }`
 * in, `{ status, json }` out, one printed report per delivery through `io.out`.
 */
export function createCaptureHandler({ secrets, verifySignature, isKnownType, shapeFingerprint, io, now = () => new Date() }) {
  let rejected = 0;
  return async function handle({ method, headerNames, signature, body }) {
    if (method !== 'POST') return { status: 405, json: { error: 'POST only.' } };
    if (body.byteLength > MAX_BODY_BYTES) return { status: 413, json: { error: 'Too large.' } };
    const stamp = now().toISOString();
    if (!(await verifySignature(body, signature, secrets))) {
      rejected += 1;
      io.out(`[${stamp}] REJECTED: the signature does not verify (${rejected} so far). Wrong HANDYPAY_TEST_WEBHOOK_SECRET, or not from HandyPay.`);
      return { status: 401, json: { error: 'Invalid signature.' } };
    }
    let parsed;
    try {
      parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
    } catch {
      io.out(`[${stamp}] VERIFIED, but the body is not JSON (${body.byteLength} bytes).`);
      return { status: 400, json: { error: 'Not JSON.' } };
    }
    const type = typeof parsed?.type === 'string' && EVENT_NAME.test(parsed.type) ? parsed.type : '?';
    io.out(`[${stamp}] DELIVERY type=${type} known=${isKnownType(type) ? 'yes' : 'NO'} bytes=${body.byteLength}`);
    io.out(`  headers: ${headerNamesLine(headerNames)}`);
    io.out('  shape:');
    for (const line of shapeFingerprint(parsed)) io.out(`    ${line}`);
    return { status: 200, json: { received: true } };
  };
}

/** The foundation pieces the receiver needs; shape.ts belongs to the payments module (DESIGN-FINAL 4.11), so a checkout without it cannot run the capture. */
export async function loadCaptureFoundation() {
  const [signature, events, shape] = await Promise.all([
    import('../worker/billing/handypay/signature.ts'),
    import('../worker/billing/handypay/events.ts'),
    import('../worker/billing/payments/shape.ts'),
  ]);
  return { verifySignature: signature.verifyHandyPaySignature, isKnownType: events.isHandyPayEventType, shapeFingerprint: shape.shapeFingerprint };
}

/** The delivery's body, or null when it is larger than MAX_BODY_BYTES (the socket is then dropped). */
function readBody(request) {
  return new Promise((resolve) => {
    const chunks = [];
    let total = 0;
    request.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        request.destroy();
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', () => resolve(null));
  });
}

/** An `http.Server` that feeds `handle`; its answers are the handler's. */
export function createCaptureServer(handle) {
  return createServer(async (request, response) => {
    const body = await readBody(request);
    if (body === null) return;
    const signature = request.headers['x-handypay-signature'];
    const outcome = await handle({
      method: request.method ?? '',
      headerNames: request.rawHeaders.filter((_, index) => index % 2 === 0),
      signature: typeof signature === 'string' ? signature : null,
      body,
    });
    response.writeHead(outcome.status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(outcome.json));
  });
}

export function parseArgs(argv) {
  let port = DEFAULT_PORT;
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--port') {
      index += 1;
      const value = Number(argv[index]);
      if (!Number.isInteger(value) || value < 1024 || value > 65535) return { error: '--port needs a number from 1024 to 65535.' };
      port = value;
    } else {
      return { error: 'Usage: npx tsx scripts/handypay-capture.mjs [--port 8787]' };
    }
  }
  return { port };
}

/** The secret from the environment, or `{ error }` that never repeats it. */
export function readWebhookSecret(env) {
  const value = env[WEBHOOK_SECRET_VARIABLE];
  if (typeof value !== 'string' || value.trim().length < MIN_SECRET_LENGTH) {
    return { error: `${WEBHOOK_SECRET_VARIABLE} is not set or too short to be a signing secret.` };
  }
  return { secret: value.trim() };
}

const isEntryPoint = Boolean(process.argv[1]) && (() => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isEntryPoint) {
  const io = { out: (line) => process.stdout.write(`${line}\n`), err: (line) => process.stderr.write(`${line}\n`) };
  const options = parseArgs(process.argv.slice(2));
  const keyed = readWebhookSecret(process.env);
  if (options.error || keyed.error) {
    io.err(options.error ?? keyed.error);
    process.exitCode = 2;
  } else {
    loadCaptureFoundation().then((foundation) => {
      const server = createCaptureServer(createCaptureHandler({ secrets: [keyed.secret], io, ...foundation }));
      server.listen(options.port, '127.0.0.1', () => io.out(`Listening on http://127.0.0.1:${options.port}/ . Point your tunnel at it, then register the tunnel URL as a test endpoint. Ctrl+C to stop; nothing is stored.`));
    }, (error) => {
      io.err(`Could not load the HandyPay foundation (${error instanceof Error ? error.message : 'unknown error'}). Run this script with "npx tsx".`);
      process.exitCode = 1;
    });
  }
}
