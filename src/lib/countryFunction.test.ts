import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
// The Pages Function runs on Cloudflare, outside this app's tsconfig; its logic is in countryPage.ts and
// the handler is exercised here with the one binding it needs, faked.
import { onRequest } from '../../functions/countries/[[path]]';

const SHELL_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'self'",
  'Cache-Control': 'public, max-age=0, must-revalidate',
  'Strict-Transport-Security': 'max-age=31536000',
  ETag: '"abc"',
};

// The real index.html shape, from the repository's own file, so the test breaks when it changes.
const INDEX_HTML = fs.readFileSync('index.html', 'utf8');

interface Run { method?: string; path?: string | string[]; host?: string; search?: string; shell?: Response }

async function run({ method = 'GET', path = 'pt', host = 'immitrip.com', search = '', shell = new Response(INDEX_HTML, { headers: SHELL_HEADERS }) }: Run = {}): Promise<{ response: Response; assetCalls: string[] }> {
  const assetCalls: string[] = [];
  const env = { ASSETS: { fetch: async (request: Request) => { assetCalls.push(new URL(request.url).pathname); return shell.clone(); } } };
  const context = { request: new Request(`https://${host}/countries/x${search}`, { method }), env, params: { path } };
  return { response: await onRequest(context), assetCalls };
}

describe('GET /countries/<code>', () => {
  it("serves the country page with index.html's own security and cache headers, and calls nothing but the assets", async () => {
    const { response, assetCalls } = await run();
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('<link rel="canonical" href="https://immitrip.com/countries/pt" />');
    expect(html).toContain('<h1>Portugal</h1>');
    expect(html).toContain('id="seo-static"');
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('Content-Security-Policy')).toBe("default-src 'self'");
    expect(response.headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('ETag')).toBeNull();
    expect(response.headers.get('X-Robots-Tag')).toBeNull();
    // No Worker, no database: the only thing read is index.html.
    expect(assetCalls).toEqual(['/']);
  });

  it('serves the same page on www and on a deployment of the Pages project', async () => {
    for (const host of ['www.immitrip.com', 'immi7.pages.dev', 'fa5e5ceb.immi7.pages.dev']) {
      expect((await run({ host })).response.status, host).toBe(200);
    }
  });

  it('answers a HEAD with the headers and no body', async () => {
    const { response } = await run({ method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
  });

  it('refuses other methods', async () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const { response } = await run({ method });
      expect(response.status, method).toBe(405);
      expect(response.headers.get('Allow')).toBe('GET, HEAD');
    }
  });

  it('moves an upper-case code to the one address, keeping the query', async () => {
    const { response } = await run({ path: 'PT', search: '?tab=comunidade' });
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe('https://immitrip.com/countries/pt?tab=comunidade');
    const mixed = await run({ path: 'Pt' });
    expect(mixed.response.headers.get('Location')).toBe('https://immitrip.com/countries/pt');
  });

  it('a code that is not an ISO country is a real 404, marked noindex, with the app behind it', async () => {
    for (const path of ['zz', 'xx', 'prt', 'p', '12', '<script>', 'pt%00', '..', ['pt', 'x'], ['..', 'etc'], '%E0%A4%A']) {
      const { response } = await run({ path });
      expect(response.status, JSON.stringify(path)).toBe(404);
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
      expect(await response.text()).toContain('<div id="root"></div>');
    }
  });

  it('answers the bare list with the plain app (it is the app\'s login-gated page)', async () => {
    const { response } = await run({ path: [] });
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('<link rel="canonical" href="https://immitrip.com/" />');
    expect(html).not.toContain('id="seo-static"');
  });

  it('refuses every host that is not the main site: ads. and business. are other products', async () => {
    for (const host of ['ads.immitrip.com', 'business.immitrip.com', 'evil.example.com', 'immitrip.com.evil.example', 'notimmi7.pages.dev']) {
      const { response, assetCalls } = await run({ host });
      expect(response.status, host).toBe(404);
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(assetCalls, host).toEqual([]);
    }
  });

  it('serves the plain app, noindex and uncached, when index.html can no longer be turned into the page', async () => {
    const shell = new Response(INDEX_HTML.replace('<div id="root"></div>', '<div id="app"></div>'), { headers: SHELL_HEADERS });
    const { response } = await run({ shell });
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.text()).not.toContain('id="seo-static"');
  });

  it("passes index.html's own failure through instead of inventing a page", async () => {
    const { response } = await run({ shell: new Response('down', { status: 503 }) });
    expect(response.status).toBe(503);
  });
});
