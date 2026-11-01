import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { DEFAULT_HANDYPAY_BASE_URL, MAX_RESPONSE_BYTES } from '../worker/billing/handypay/client.ts';
import { isHandyPayApiKey } from '../worker/billing/handypay/config.ts';
import { parseEnvelope } from '../worker/billing/handypay/responses.ts';
import { TEST_API_KEY, TEST_LIVE_API_KEY } from '../worker/billing/handypay/testkit.ts';
import { WEBHOOK_SECRET_NAME, createHandyPayApi, createTerminalPrompter, parseArgs, run, storeSecretWithWrangler } from './handypay-register-endpoint.mjs';

const REQUEST_ID = '5B536FD2-F701-4DF3-B7A3-091F90040208';
const SECRET = 'whsec_FAKE-signing-secret-0123456789';
const LEAK = 'LEAK-MARKER-must-never-be-printed';
const WEBHOOK_URL = 'https://immitrip.com/api/credits/webhook';
const EVENTS = ['checkout.session.completed', 'customer.subscription.updated', 'invoice.paid'];
const FOUNDATION = { isHandyPayApiKey, baseUrl: DEFAULT_HANDYPAY_BASE_URL, maxBytes: MAX_RESPONSE_BYTES, parseEnvelope, requiredEvents: EVENTS };

function envelope(data) {
  return new Response(JSON.stringify({ success: true, data, request_id: REQUEST_ID }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

/** A HandyPay that only knows the three endpoint calls, and records every request it gets. */
function fakeHandyPay({ existing = [], create = () => ({ id: 'we_FAKE0001', url: WEBHOOK_URL, events: EVENTS, isActive: true, consecutiveFailures: 0, secret: SECRET, leak: LEAK }), failDelete = false } = {}) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, method: init.method, headers: init.headers, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    const path = new URL(url).pathname.replace('/api/v1', '');
    if (init.method === 'GET' && path === '/webhook-endpoints') return envelope(existing);
    if (init.method === 'POST' && path === '/webhook-endpoints') return envelope(create());
    if (init.method === 'DELETE' && path.startsWith('/webhook-endpoints/')) {
      return failDelete ? new Response(JSON.stringify({ success: false, error: { code: 'server_error' }, request_id: REQUEST_ID }), { status: 500 }) : envelope({ deleted: true });
    }
    return new Response('{}', { status: 404 });
  };
  return { fetchImpl, requests };
}

/** A prompter that answers from a script and remembers every question. */
function scriptedPrompter(answers) {
  const queue = [...answers];
  const asked = [];
  const next = async (question) => {
    asked.push(question);
    return queue.length > 0 ? queue.shift() : '';
  };
  return { ask: next, askHidden: next, close: () => {}, asked };
}

function capture() {
  const lines = [];
  return { io: { out: (line) => lines.push(line), err: (line) => lines.push(line) }, text: () => lines.join('\n') };
}

async function runCommand({ argv, answers, handyPay = fakeHandyPay(), storeSecret = async () => true }) {
  const output = capture();
  const prompter = scriptedPrompter(answers);
  const stored = [];
  const code = await run({
    argv,
    io: output.io,
    prompter,
    loadFoundation: async () => FOUNDATION,
    fetchImpl: handyPay.fetchImpl,
    storeSecret: async (secret) => {
      stored.push(secret);
      return storeSecret(secret);
    },
  });
  return { code, text: output.text(), requests: handyPay.requests, stored, asked: prompter.asked };
}

describe('handypay-register-endpoint: what it prints', () => {
  it('prints only the endpoint id and the secret LENGTH: no secret, no key, no part of the response body', async () => {
    const result = await runCommand({ argv: ['--url', WEBHOOK_URL], answers: [TEST_API_KEY] });
    expect(result.code).toBe(0);
    expect(result.text).toContain('Endpoint created: we_FAKE0001');
    expect(result.text).toContain(`(${SECRET.length} characters)`);
    for (const forbidden of [SECRET, SECRET.slice(0, 12), LEAK, TEST_API_KEY, 'Bearer']) expect(result.text).not.toContain(forbidden);
  });

  it('prints no secret and no response body when the creation fails or the answer is unusable', async () => {
    const shortSecret = fakeHandyPay({ create: () => ({ id: 'we_FAKE0002', secret: 'short', leak: LEAK }) });
    const refused = await runCommand({ argv: ['--url', WEBHOOK_URL], answers: [TEST_API_KEY], handyPay: shortSecret });
    expect(refused.code).toBe(1);
    expect(refused.text).not.toContain(LEAK);
    expect(refused.text).not.toContain('short');

    const failing = { requests: [], fetchImpl: async () => new Response(JSON.stringify({ success: false, error: { code: 'invalid_request', message: LEAK }, request_id: REQUEST_ID }), { status: 400 }) };
    const failed = await runCommand({ argv: ['--url', WEBHOOK_URL], answers: [TEST_API_KEY], handyPay: failing });
    expect(failed.code).toBe(1);
    expect(failed.text).toContain('HTTP 400, code invalid_request');
    expect(failed.text).not.toContain(LEAK);
  });

  it('--check prints id, url, isActive, consecutiveFailures and events, and nothing else (no secret, no query, no other field)', async () => {
    const handyPay = fakeHandyPay({
      existing: [
        { id: 'we_A', url: `${WEBHOOK_URL}?token=${LEAK}`, isActive: false, consecutiveFailures: 10, events: ['invoice.paid', 'not a name!'], secret: SECRET, leak: LEAK },
        'garbage',
      ],
    });
    const result = await runCommand({ argv: ['--check'], answers: [TEST_API_KEY], handyPay });
    expect(result.code).toBe(0);
    expect(result.text).toContain('id=we_A url=https://immitrip.com/api/credits/webhook isActive=false consecutiveFailures=10 events=invoice.paid,?');
    expect(result.text).toContain('id=(unreadable)');
    for (const forbidden of [SECRET, LEAK, 'token']) expect(result.text).not.toContain(forbidden);
    expect(result.requests.map((request) => request.method)).toEqual(['GET']);
  });
});

describe('handypay-register-endpoint: live and test keys', () => {
  it('refuses a LIVE key without --live, before any request', async () => {
    const result = await runCommand({ argv: ['--url', WEBHOOK_URL], answers: [TEST_LIVE_API_KEY] });
    expect(result.code).toBe(2);
    expect(result.requests).toEqual([]);
    expect(result.text).toContain('pass --live');
  });

  it('refuses --live next to a test key, before any request', async () => {
    const result = await runCommand({ argv: ['--url', WEBHOOK_URL, '--live'], answers: [TEST_API_KEY] });
    expect(result.code).toBe(2);
    expect(result.requests).toEqual([]);
  });

  it('accepts a LIVE key with --live only after the typed word LIVE', async () => {
    for (const typed of ['', 'live', 'yes', 'LIVE please']) {
      const refused = await runCommand({ argv: ['--url', WEBHOOK_URL, '--live'], answers: [TEST_LIVE_API_KEY, typed] });
      expect(refused.code, typed).toBe(2);
      expect(refused.requests, typed).toEqual([]);
    }
    const accepted = await runCommand({ argv: ['--url', WEBHOOK_URL, '--live'], answers: [TEST_LIVE_API_KEY, 'LIVE'] });
    expect(accepted.code).toBe(0);
    expect(accepted.asked.at(-1)).toContain('LIVE');
    expect(accepted.requests[0].headers.Authorization).toBe(`Bearer ${TEST_LIVE_API_KEY}`);
  });

  it('refuses anything that is not a HandyPay key, before any request, without repeating it', async () => {
    const result = await runCommand({ argv: ['--check'], answers: ['sk_live_NOT-A-HANDYPAY-KEY-0000'] });
    expect(result.code).toBe(2);
    expect(result.requests).toEqual([]);
    expect(result.text).not.toContain('sk_live');
  });
});

describe('handypay-register-endpoint: a foundation without the event list (amendment A3 not merged)', () => {
  const withoutEvents = { ...FOUNDATION, requiredEvents: undefined };
  const runWithout = async (argv) => {
    const output = capture();
    const prompter = scriptedPrompter([TEST_API_KEY]);
    const handyPay = fakeHandyPay();
    const code = await run({ argv, io: output.io, prompter, loadFoundation: async () => withoutEvents, fetchImpl: handyPay.fetchImpl, storeSecret: async () => true });
    return { code, text: output.text(), requests: handyPay.requests, asked: prompter.asked };
  };

  it('creating stops before the key is asked and before any request', async () => {
    const result = await runWithout(['--url', WEBHOOK_URL]);
    expect(result.code).toBe(1);
    expect(result.text).toContain('REQUIRED_WEBHOOK_EVENTS');
    expect(result.asked).toEqual([]);
    expect(result.requests).toEqual([]);
  });

  it('--check does not need the list', async () => {
    const result = await runWithout(['--check']);
    expect(result.code).toBe(0);
    expect(result.requests.map((request) => request.method)).toEqual(['GET']);
  });
});

describe('handypay-register-endpoint: what it sends', () => {
  it('creates the endpoint with the required events, then stores the returned secret exactly once', async () => {
    const result = await runCommand({ argv: ['--url', WEBHOOK_URL], answers: [TEST_API_KEY] });
    expect(result.requests.map((request) => request.method)).toEqual(['GET', 'POST']);
    expect(result.requests[1].body).toEqual({ url: WEBHOOK_URL, events: EVENTS });
    expect(result.stored).toEqual([SECRET]);
  });

  it('says when another endpoint already points at the same URL', async () => {
    const handyPay = fakeHandyPay({ existing: [{ id: 'we_OLD', url: WEBHOOK_URL, isActive: true, consecutiveFailures: 0, events: EVENTS }] });
    const result = await runCommand({ argv: ['--url', WEBHOOK_URL], answers: [TEST_API_KEY], handyPay });
    expect(result.text).toContain('1 endpoint(s) already point at this URL');
  });

  it('deletes the new endpoint when the Worker secret cannot be stored, and prints no secret', async () => {
    const result = await runCommand({ argv: ['--url', WEBHOOK_URL], answers: [TEST_API_KEY], storeSecret: async () => false });
    expect(result.code).toBe(1);
    expect(result.requests.map((request) => request.method)).toEqual(['GET', 'POST', 'DELETE']);
    expect(result.requests[2].url).toMatch(/\/webhook-endpoints\/we_FAKE0001$/);
    expect(result.text).toContain('was deleted again');
    expect(result.text).not.toContain(SECRET);
  });

  it('says so when the new endpoint cannot be deleted either', async () => {
    const result = await runCommand({ argv: ['--url', WEBHOOK_URL], answers: [TEST_API_KEY], storeSecret: async () => false, handyPay: fakeHandyPay({ failDelete: true }) });
    expect(result.code).toBe(1);
    expect(result.text).toContain('could NOT be deleted');
  });

  it('refuses a URL that is not plain https, before reading the key', async () => {
    for (const bad of ['http://immitrip.com/hook', 'https://user:pw@immitrip.com/hook', `${WEBHOOK_URL}?k=1`, `${WEBHOOK_URL}#x`, 'not a url']) {
      const result = await runCommand({ argv: ['--url', bad], answers: [TEST_API_KEY] });
      expect(result.code, bad).toBe(2);
      expect(result.asked, bad).toEqual([]);
      expect(result.requests, bad).toEqual([]);
    }
  });

  it('never takes the key as an argument and does not echo an unknown argument', () => {
    const parsed = parseArgs(['--check', TEST_API_KEY]);
    expect(parsed.error).toBeTruthy();
    expect(parsed.error).not.toContain(TEST_API_KEY);
    expect(parseArgs(['--check', '--url', WEBHOOK_URL]).error).toBeTruthy();
    expect(parseArgs([]).error).toBeTruthy();
    expect(parseArgs(['--help']).help).toBe(true);
  });

  it('fails closed with a hint when the foundation cannot be loaded, without asking for the key', async () => {
    const output = capture();
    const prompter = scriptedPrompter([TEST_API_KEY]);
    const code = await run({ argv: ['--check'], io: output.io, prompter, loadFoundation: async () => { throw new Error('REQUIRED_WEBHOOK_EVENTS missing'); } });
    expect(code).toBe(1);
    expect(output.text()).toContain('npx tsx');
    expect(prompter.asked).toEqual([]);
  });
});

describe('handypay-register-endpoint: the raw call', () => {
  it('never throws on a network failure, an oversized answer or an HTML answer, and returns no body', async () => {
    const call = (fetchImpl) => createHandyPayApi({ apiKey: TEST_API_KEY, baseUrl: DEFAULT_HANDYPAY_BASE_URL, maxBytes: 64, parseEnvelope, fetchImpl });
    expect(await call(async () => { throw new Error(`boom ${LEAK}`); })('GET', '/account')).toEqual({ ok: false, status: null, code: 'network_error', requestId: null, data: undefined });
    expect((await call(async () => new Response('x'.repeat(200)))('GET', '/account')).code).toBe('invalid_response');
    expect((await call(async () => new Response('<html>blocked</html>', { status: 403 }))('GET', '/account')).code).toBe('invalid_response');
  });

  it('refuses a path that is not a plain API path, and never follows a redirect', async () => {
    const seen = [];
    const call = createHandyPayApi({ apiKey: TEST_API_KEY, baseUrl: DEFAULT_HANDYPAY_BASE_URL, maxBytes: MAX_RESPONSE_BYTES, parseEnvelope, fetchImpl: async (url, init) => { seen.push(init.redirect); return envelope({}); } });
    await expect(call('GET', '/../../etc?x=1')).rejects.toThrow(TypeError);
    await call('GET', '/account');
    expect(seen).toEqual(['manual']);
  });

  it('counts through beforeRequest, so a caller can cap its own requests', async () => {
    let allowed = 2;
    const call = createHandyPayApi({
      apiKey: TEST_API_KEY, baseUrl: DEFAULT_HANDYPAY_BASE_URL, maxBytes: MAX_RESPONSE_BYTES, parseEnvelope, fetchImpl: async () => envelope({}),
      beforeRequest: () => { if (allowed-- <= 0) throw new Error('cap'); },
    });
    await call('GET', '/account');
    await call('GET', '/account');
    await expect(call('GET', '/account')).rejects.toThrow('cap');
  });
});

describe('handypay-register-endpoint: the Worker secret', () => {
  it('hands the secret to wrangler on the child stdin only: not in the command, the options or the output', async () => {
    const spawned = [];
    const stdinChunks = [];
    const spawnImpl = (command, options) => {
      const child = new EventEmitter();
      child.stdin = new PassThrough();
      child.stdin.on('data', (chunk) => stdinChunks.push(chunk.toString()));
      spawned.push({ command, options });
      child.stdin.on('finish', () => setImmediate(() => child.emit('close', 0)));
      return child;
    };
    expect(await storeSecretWithWrangler(SECRET, { spawnImpl })).toBe(true);
    expect(spawned[0].command).toBe(`npx wrangler secret put ${WEBHOOK_SECRET_NAME} --config wrangler.worker.jsonc`);
    expect(JSON.stringify(spawned[0])).not.toContain(SECRET);
    expect(spawned[0].options.stdio).toEqual(['pipe', 'ignore', 'ignore']);
    expect(stdinChunks.join('')).toBe(SECRET);
  });

  it('reports false when wrangler fails or cannot start', async () => {
    const failing = (event, value) => () => {
      const child = new EventEmitter();
      child.stdin = new PassThrough();
      setImmediate(() => child.emit(event, value));
      return child;
    };
    expect(await storeSecretWithWrangler(SECRET, { spawnImpl: failing('close', 1) })).toBe(false);
    expect(await storeSecretWithWrangler(SECRET, { spawnImpl: failing('error', new Error('ENOENT')) })).toBe(false);
  });
});

describe('handypay-register-endpoint: the prompt', () => {
  it('does not echo the hidden answer, and echoes a visible one', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const shown = [];
    output.on('data', (chunk) => shown.push(chunk.toString()));
    const prompter = createTerminalPrompter({ input, output, terminal: true });
    // Typed after the prompt appears, as a person types: the echo is muted from the moment the question is shown.
    const hidden = prompter.askHidden('key: ');
    input.write(`${TEST_API_KEY}\n`);
    expect(await hidden).toBe(TEST_API_KEY);
    expect(shown.join('')).toContain('key: ');
    expect(shown.join('')).not.toContain('FAKE');
    const visible = prompter.ask('confirm: ');
    input.write('LIVE\n');
    expect(await visible).toBe('LIVE');
    expect(shown.join('')).toContain('LIVE');
    prompter.close();
  });

  it('reads two piped lines in order and fails when the input ends early', async () => {
    const input = new PassThrough();
    const prompter = createTerminalPrompter({ input, output: new PassThrough(), terminal: false });
    input.write('first\nsecond\n');
    input.end();
    expect(await prompter.askHidden('a: ')).toBe('first');
    expect(await prompter.ask('b: ')).toBe('second');
    await expect(prompter.ask('c: ')).rejects.toThrow('ended');
  });
});
