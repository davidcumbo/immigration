#!/usr/bin/env node
/**
 * Registers the HandyPay webhook endpoint (docs/runbooks/handypay.md, go-live step 1) and hands the
 * signing secret to the Worker WITHOUT ever showing it.
 *
 *   npx tsx scripts/handypay-register-endpoint.mjs --url https://immitrip.com/api/credits/webhook [--live]
 *   npx tsx scripts/handypay-register-endpoint.mjs --check [--live]
 *
 * `npx tsx` rather than `node`: the HandyPay foundation (worker/billing/handypay/) is TypeScript with
 * extension-less imports, which Node's own type stripping cannot load.
 *
 * What it does, in this order:
 *   1. reads the API key from stdin WITHOUT echo (a hidden prompt on a terminal, the first line when
 *      piped). The key is never a command-line argument: PSReadLine and shell history keep those in
 *      plain text, and it is never an environment variable the script prints;
 *   2. a LIVE key (hp_live_) is accepted only with --live AND the word LIVE typed at a prompt. Real
 *      money needs two deliberate acts; a --live flag next to a test key is refused too, so the
 *      operator never believes they are in the mode they are not;
 *   3. lists the existing endpoints (it proves the key works before anything is created) and says how
 *      many already point at the same URL: every active endpoint gets its own signed copy of each
 *      event, and HandyPay has no way to change or reactivate one;
 *   4. creates the endpoint with REQUIRED_WEBHOOK_EVENTS. The answer carries the signing secret ONCE;
 *   5. pipes that secret into `wrangler secret put HIMMIH_PAY_WEBHOOK_SECRET --config wrangler.worker.jsonc`
 *      through the child's stdin and drops the child's output. If the Worker refuses it, the endpoint
 *      is deleted again: a secret nobody holds can never verify a delivery, and the endpoint would fail
 *      ten times and deactivate itself silently;
 *   6. prints the endpoint id and the secret's LENGTH. Nothing else from the answer is ever printed:
 *      not the secret, not the body, not the key, not a header.
 *
 * --check prints, for each endpoint, its id, url (without any query), isActive, consecutiveFailures and
 * events, and nothing else.
 *
 * The raw request helper (createHandyPayApi) is exported for scripts/handypay-smoke.mjs: the
 * foundation client (worker/billing/handypay/client.ts) has no call for creating an endpoint or reading
 * the account, and the smoke needs the wire shape the client's strict mappers hide.
 */
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import readline from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';

export const WEBHOOK_SECRET_NAME = 'HIMMIH_PAY_WEBHOOK_SECRET';
const WRANGLER_COMMAND = `npx wrangler secret put ${WEBHOOK_SECRET_NAME} --config wrangler.worker.jsonc`;
/** The shortest signing secret the Worker accepts (foundation amendment A4); a shorter answer is not stored. */
const MIN_SECRET_LENGTH = 16;
const REQUEST_TIMEOUT_MS = 15_000;
const WRANGLER_TIMEOUT_MS = 120_000;
const ID = /^[A-Za-z0-9_-]{1,200}$/;
const EVENT_NAME = /^[a-z_.]{1,60}$/;
const PATH = /^\/[A-Za-z0-9/_-]*$/;

// ---------------------------------------------------------------------------------------------
// The raw API call
// ---------------------------------------------------------------------------------------------

/** The answer's text, or null when it is larger than `maxBytes` (refused from Content-Length, or counted while streaming) or not UTF-8. */
async function readBoundedText(response, maxBytes) {
  const declared = response.headers.get('Content-Length');
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
  } catch {
    return null;
  }
}

/**
 * One HandyPay call that never throws on a bad answer and never hands the raw text to anyone:
 * `{ ok, status, code, requestId, data }`. `code` is the vendor's sanitised error code, or one of our
 * own ('network_error', 'invalid_response'); `data` exists only when the envelope was a success.
 * `beforeRequest` runs before each request (the smoke's request counter throws there).
 */
export function createHandyPayApi({ apiKey, baseUrl, maxBytes, parseEnvelope, fetchImpl = fetch, beforeRequest }) {
  return async function call(method, path, body) {
    if (!PATH.test(path)) throw new TypeError('HandyPay: the path is not a plain API path');
    if (beforeRequest) beforeRequest();
    const headers = { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response;
    let text;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        redirect: 'manual',
      });
      text = await readBoundedText(response, maxBytes);
    } catch {
      return { ok: false, status: null, code: 'network_error', requestId: null, data: undefined };
    }
    const envelope = text === null ? null : parseEnvelope(text);
    if (envelope === null) return { ok: false, status: response.status, code: 'invalid_response', requestId: null, data: undefined };
    if (envelope.success && response.ok) return { ok: true, status: response.status, code: null, requestId: envelope.requestId, data: envelope.data };
    return { ok: false, status: response.status, code: envelope.success ? 'invalid_response' : envelope.code, requestId: envelope.requestId, data: undefined };
  };
}

/** What the foundation gives every script here; loaded lazily so `--help` and the unit tests need no TypeScript loader. */
export async function loadCoreFoundation() {
  const [config, client, responses, events] = await Promise.all([
    import('../worker/billing/handypay/config.ts'),
    import('../worker/billing/handypay/client.ts'),
    import('../worker/billing/handypay/responses.ts'),
    import('../worker/billing/handypay/events.ts'),
  ]);
  return {
    isHandyPayApiKey: config.isHandyPayApiKey,
    baseUrl: client.DEFAULT_HANDYPAY_BASE_URL,
    maxBytes: client.MAX_RESPONSE_BYTES,
    parseEnvelope: responses.parseEnvelope,
    requiredEvents: events.REQUIRED_WEBHOOK_EVENTS,
  };
}

/**
 * The events an endpoint must subscribe to. Only creating an endpoint needs them, so only that path
 * asks; a foundation without the list (amendment A3 not merged) stops it before anything is typed.
 */
export function requiredEventsOf(foundation) {
  if (!Array.isArray(foundation.requiredEvents) || foundation.requiredEvents.length === 0) {
    throw new Error('worker/billing/handypay/events.ts exports no REQUIRED_WEBHOOK_EVENTS (foundation amendment A3 is not merged)');
  }
  return foundation.requiredEvents;
}

/** What a failed call may say: the status and the sanitised code, never the body. */
export function describeFailure(result) {
  return `HTTP ${result.status ?? 'none'}, code ${result.code ?? 'none'}${result.requestId ? `, request ${result.requestId}` : ''}`;
}

// ---------------------------------------------------------------------------------------------
// Prompts: the key is read without echo
// ---------------------------------------------------------------------------------------------

/**
 * Line prompts on stdin with the question on stderr (stdout stays free for results). `askHidden`
 * mutes the terminal's echo while the answer is typed; piped input has no echo to begin with.
 * Lines are taken from readline's async iterator so that a piped second line is not lost while the
 * first prompt is being answered.
 */
export function createTerminalPrompter({ input = process.stdin, output = process.stderr, terminal = Boolean(input.isTTY) } = {}) {
  let muted = false;
  const echo = new Writable({
    write(chunk, encoding, done) {
      if (!muted) output.write(chunk, encoding);
      done();
    },
  });
  const lines = readline.createInterface({ input, output: echo, terminal })[Symbol.asyncIterator]();
  async function ask(question, hidden) {
    output.write(question);
    muted = hidden;
    const { value, done } = await lines.next();
    muted = false;
    if (hidden) output.write('\n');
    if (done) throw new Error('The input ended before the answer.');
    return value;
  }
  return {
    ask: (question) => ask(question, false),
    askHidden: (question) => ask(question, true),
    close: () => lines.return?.(),
  };
}

// ---------------------------------------------------------------------------------------------
// The Worker side: wrangler secret put, through the child's stdin
// ---------------------------------------------------------------------------------------------

/**
 * Stores the secret as the Worker secret. The value travels on the child's stdin only: it is not in
 * a command line, an environment variable or a file, and the child's output is dropped so that
 * nothing wrangler might say can reach a log. Resolves true when wrangler exited 0.
 */
export function storeSecretWithWrangler(secret, { spawnImpl = spawn } = {}) {
  return new Promise((resolve) => {
    // The command is a constant (no user input in it); `shell` is only how Windows runs npx.cmd.
    const child = spawnImpl(WRANGLER_COMMAND, { shell: true, stdio: ['pipe', 'ignore', 'ignore'], timeout: WRANGLER_TIMEOUT_MS });
    child.on('error', () => resolve(false));
    child.on('close', (code) => resolve(code === 0));
    // A wrangler that quits before reading ends the pipe early; its exit code is what reports it.
    child.stdin.on('error', () => {});
    child.stdin.end(secret);
  });
}

// ---------------------------------------------------------------------------------------------
// The command
// ---------------------------------------------------------------------------------------------

const USAGE = [
  'Usage:',
  '  npx tsx scripts/handypay-register-endpoint.mjs --url https://<host>/api/credits/webhook [--live]',
  '  npx tsx scripts/handypay-register-endpoint.mjs --check [--live]',
  '',
  '  --url <https url>  create the endpoint and store its signing secret as the Worker secret ' + WEBHOOK_SECRET_NAME,
  '  --check            list id, url, isActive, consecutiveFailures and events of the existing endpoints',
  '  --live             required for an hp_live_ key (and refused for an hp_test_ key); a typed LIVE confirms it',
  '',
  'The API key is read from stdin without echo. It is never an argument.',
].join('\n');

export function parseArgs(argv) {
  const options = { help: false, check: false, live: false, url: null };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--check') options.check = true;
    else if (arg === '--live') options.live = true;
    else if (arg === '--url') {
      index += 1;
      if (argv[index] === undefined) return { error: '--url needs a value.' };
      options.url = argv[index];
    } else {
      // Not echoed: a key pasted as an argument must not be repeated back.
      return { error: `Unknown argument at position ${index + 1}.` };
    }
  }
  if (!options.help && options.check === (options.url !== null)) return { error: 'Give exactly one of --url <https url> or --check.' };
  return options;
}

/** The parsed URL when it is https without credentials; null otherwise. */
export function httpsUrl(value) {
  if (typeof value !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  return parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '' ? parsed : null;
}

/** `origin + pathname` of an https URL, or null: what is printed or compared never includes a query or fragment, which could carry a secret. */
export function plainHttpsUrl(value) {
  const parsed = httpsUrl(value);
  return parsed === null ? null : `${parsed.origin}${parsed.pathname}`;
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One `--check` line: the five fields, each re-validated, nothing else from the entry. */
function endpointLine(entry) {
  if (!isRecord(entry)) return 'id=(unreadable)';
  const id = typeof entry.id === 'string' && ID.test(entry.id) ? entry.id : '(unreadable)';
  const url = plainHttpsUrl(entry.url) ?? '(unreadable)';
  const active = typeof entry.isActive === 'boolean' ? String(entry.isActive) : '(unreadable)';
  const failures = Number.isInteger(entry.consecutiveFailures) && entry.consecutiveFailures >= 0 ? String(entry.consecutiveFailures) : '(unreadable)';
  const events = Array.isArray(entry.events) ? entry.events.slice(0, 50).map((name) => (typeof name === 'string' && EVENT_NAME.test(name) ? name : '?')).join(',') : '(unreadable)';
  return `id=${id} url=${url} isActive=${active} consecutiveFailures=${failures} events=${events}`;
}

async function listEndpoints(api, io) {
  const listed = await api('GET', '/webhook-endpoints');
  if (!listed.ok || !Array.isArray(listed.data)) {
    io.err(listed.ok ? 'The endpoint list had an unexpected shape.' : `Listing the endpoints failed: ${describeFailure(listed)}.`);
    return null;
  }
  return listed.data;
}

/**
 * POST /webhook-endpoints. `failure` is a printable sentence or null; `id` is the validated endpoint
 * id or null; `secret` is the signing secret or null when the answer carried none that is usable
 * (too short to be one). The secret is returned to the caller and to nobody else.
 */
export async function requestWebhookEndpoint(api, url, events) {
  const created = await api('POST', '/webhook-endpoints', { url, events });
  if (!created.ok) return { failure: `Creating the endpoint failed: ${describeFailure(created)}.`, id: null, secret: null };
  const data = created.data;
  return {
    failure: null,
    id: isRecord(data) && typeof data.id === 'string' && ID.test(data.id) ? data.id : null,
    secret: isRecord(data) && typeof data.secret === 'string' && data.secret.length >= MIN_SECRET_LENGTH ? data.secret : null,
  };
}

async function createEndpoint({ api, io, url, requiredEvents, storeSecret }) {
  const existing = await listEndpoints(api, io);
  if (existing === null) return 1;
  const sameUrl = existing.filter((entry) => isRecord(entry) && plainHttpsUrl(entry.url) === url).length;
  if (sameUrl > 0) {
    io.out(`Note: ${sameUrl} endpoint(s) already point at this URL. Each active endpoint gets its own copy of every event: delete the old one once this one is verified.`);
  }

  const { failure, id, secret } = await requestWebhookEndpoint(api, url, requiredEvents);
  if (failure !== null) {
    io.err(failure);
    return 1;
  }
  if (id === null) {
    io.err('The endpoint was probably created but its id could not be read. Run --check to find it and delete it in the HandyPay dashboard.');
    return 1;
  }

  // From here the secret exists only in this process. If it cannot be stored, the endpoint goes too.
  const stored = secret !== null && (await storeSecret(secret));
  if (!stored) {
    const removed = await api('DELETE', `/webhook-endpoints/${id}`);
    io.err(secret === null ? 'The answer carried no usable signing secret.' : `wrangler could not store ${WEBHOOK_SECRET_NAME} (is it logged in? try "npx wrangler whoami").`);
    io.err(removed.ok ? `The new endpoint ${id} was deleted again; nothing is registered.` : `The new endpoint ${id} could NOT be deleted (${describeFailure(removed)}): delete it in the HandyPay dashboard.`);
    return 1;
  }
  io.out(`Endpoint created: ${id}`);
  io.out(`Signing secret stored as ${WEBHOOK_SECRET_NAME} (${secret.length} characters).`);
  io.out(`Events registered: ${requiredEvents.length}. Next: run --check, then the edge probe of the runbook (go-live step 2).`);
  return 0;
}

/**
 * The whole command with every side effect injected, so a test can run it with a fake HandyPay, a
 * scripted prompter and a captured output. Returns the exit code.
 */
export async function run({ argv, io, prompter, loadFoundation, fetchImpl = fetch, storeSecret = storeSecretWithWrangler }) {
  const options = parseArgs(argv);
  if (options.error) {
    io.err(options.error);
    io.err(USAGE);
    return 2;
  }
  if (options.help) {
    io.out(USAGE);
    return 0;
  }
  let url = null;
  if (options.url !== null) {
    const parsed = httpsUrl(options.url);
    if (parsed === null || parsed.search !== '' || parsed.hash !== '') {
      io.err('--url must be an https URL without credentials, query or fragment.');
      return 2;
    }
    url = plainHttpsUrl(options.url);
  }

  let foundation;
  try {
    foundation = await loadFoundation();
  } catch (error) {
    io.err(`Could not load the HandyPay foundation (${error instanceof Error ? error.message : 'unknown error'}). Run this script with "npx tsx".`);
    return 1;
  }
  let requiredEvents = null;
  if (url !== null) {
    try {
      requiredEvents = requiredEventsOf(foundation);
    } catch (error) {
      io.err(error.message);
      return 1;
    }
  }

  const apiKey = (await prompter.askHidden('HandyPay API key (not shown): ')).trim();
  if (!foundation.isHandyPayApiKey(apiKey)) {
    io.err('That is not a HandyPay API key (expected hp_live_... or hp_test_...).');
    return 2;
  }
  const live = apiKey.startsWith('hp_live_');
  if (live && !options.live) {
    io.err('This is a LIVE key: pass --live to use it.');
    return 2;
  }
  if (!live && options.live) {
    io.err('--live was given but the key is a test key.');
    return 2;
  }
  if (live && (await prompter.ask('This key moves REAL money. Type LIVE to continue: ')).trim() !== 'LIVE') {
    io.err('Not confirmed; nothing was sent.');
    return 2;
  }

  const api = createHandyPayApi({ apiKey, baseUrl: foundation.baseUrl, maxBytes: foundation.maxBytes, parseEnvelope: foundation.parseEnvelope, fetchImpl });
  if (options.check) {
    const endpoints = await listEndpoints(api, io);
    if (endpoints === null) return 1;
    io.out(`${endpoints.length} endpoint(s).`);
    for (const entry of endpoints) io.out(endpointLine(entry));
    return 0;
  }
  return createEndpoint({ api, io, url, requiredEvents, storeSecret });
}

const isEntryPoint = Boolean(process.argv[1]) && (() => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isEntryPoint) {
  const prompter = createTerminalPrompter();
  const io = { out: (line) => process.stdout.write(`${line}\n`), err: (line) => process.stderr.write(`${line}\n`) };
  run({ argv: process.argv.slice(2), io, prompter, loadFoundation: loadCoreFoundation })
    .then((code) => {
      prompter.close();
      process.exitCode = code;
    })
    .catch(() => {
      // Nothing the failure carries is printed: an error object may hold a request with the key in it.
      io.err('The registration failed unexpectedly; nothing more is known. Run --check to see what exists.');
      process.exitCode = 1;
    });
}
