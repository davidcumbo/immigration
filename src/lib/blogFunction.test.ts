import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
// The Pages Function runs on Cloudflare, outside this app's tsconfig; its logic is in blogPage.ts and
// the handler is exercised here with the two bindings it needs, faked.
import { onRequest } from '../../functions/blog/[[path]]';

const SHELL_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Security-Policy': "default-src 'self'",
  'Cache-Control': 'public, max-age=0, must-revalidate',
  'Strict-Transport-Security': 'max-age=31536000',
  ETag: '"abc"',
};

// The real index.html shape, from the repository's own file, so the test breaks when it changes.
const INDEX_HTML = fs.readFileSync('index.html', 'utf8');

const ROW = {
  slug: 'angola-to-portugal-visa-options',
  title: 'Angola to Portugal: the visa options you have',
  content: 'The visa that you need depends on the reason for your move and the time that you plan to stay in the country.',
  summary: 'The main visa routes from Angola to Portugal.',
  cover_image: null,
  category: null,
  author_name: null,
  read_time: null,
  created_at: '2026-03-02T10:00:00Z',
};

interface Fakes { apiCalls: string[]; run: (init: { method?: string; slug?: string | string[]; host?: string; api?: () => Promise<Response> }) => Promise<Response> }

function fakes(shell: Response = new Response(INDEX_HTML, { headers: SHELL_HEADERS })): Fakes {
  const apiCalls: string[] = [];
  return {
    apiCalls,
    run: async ({ method = 'GET', slug = ROW.slug, host = 'immitrip.com', api = async () => Response.json(ROW) }) => {
      const env = {
        ASSETS: { fetch: async () => shell.clone() },
        API: { fetch: async (request: Request) => { apiCalls.push(new URL(request.url).pathname + new URL(request.url).search); return api(); } },
      };
      const context = { request: new Request(`https://${host}/blog/x`, { method }), env, params: { path: slug } };
      return onRequest(context);
    },
  };
}

describe('GET /blog/<slug>', () => {
  it('serves the article page with index.html\'s own security and cache headers', async () => {
    const f = fakes();
    const response = await f.run({});
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain('<link rel="canonical" href="https://immitrip.com/blog/angola-to-portugal-visa-options" />');
    expect(html).toContain('id="seo-static"');
    expect(response.headers.get('Content-Security-Policy')).toBe("default-src 'self'");
    expect(response.headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('ETag')).toBeNull();
    expect(response.headers.get('X-Robots-Tag')).toBeNull();
    expect(f.apiCalls).toEqual([`/api/public/blog?slug=${ROW.slug}`]);
  });

  it('answers a HEAD with the headers and no body', async () => {
    const response = await fakes().run({ method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
  });

  it('refuses other methods', async () => {
    expect((await fakes().run({ method: 'POST' })).status).toBe(405);
  });

  it('is a real 404 for a slug that is not an article, without asking the Worker', async () => {
    for (const slug of ['Bad Slug', '../etc', 'a--b', '', '%E0%A4%A']) {
      const f = fakes();
      const response = await f.run({ slug });
      expect(response.status).toBe(404);
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
      expect(f.apiCalls).toEqual([]);
    }
  });

  it('answers 404 on every host that is not the main site\x27s, never the social app\x27s page', async () => {
    for (const host of ['ads.immitrip.com', 'business.immitrip.com', 'evil.example', 'immitrip.com.evil.example', 'xwww.immitrip.com']) {
      const f = fakes();
      const response = await f.run({ host });
      expect(response.status, host).toBe(404);
      expect(await response.text()).not.toContain('id="root"');
      expect(f.apiCalls, host).toEqual([]);
    }
    for (const host of ['immitrip.com', 'www.immitrip.com', 'abc123.immi7.pages.dev', 'immi7.pages.dev']) {
      expect((await fakes().run({ host })).status, host).toBe(200);
    }
  });

  it('is a real 404 for more than one segment, and the plain app for none', async () => {
    const deep = fakes();
    expect((await deep.run({ slug: [ROW.slug, 'extra'] })).status).toBe(404);
    expect(deep.apiCalls).toEqual([]);
    const none = fakes();
    const response = await none.run({ slug: [] });
    expect(response.status).toBe(200);
    expect(none.apiCalls).toEqual([]);
    expect(await response.text()).not.toContain('id="seo-static"');
  });

  it('is a real 404 when the platform has no such article', async () => {
    const response = await fakes().run({ api: async () => new Response('{}', { status: 404 }) });
    expect(response.status).toBe(404);
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
  });

  it('serves the plain app, marked noindex and uncached, when the Worker fails', async () => {
    for (const api of [
      async () => { throw new Error('binding down'); },
      async () => new Response('boom', { status: 500 }),
      async () => new Response('not json', { status: 200 }),
      async () => Response.json({ not: 'an article' }),
    ]) {
      const response = await fakes().run({ api });
      const html = await response.text();
      expect(response.status).toBe(200);
      expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(html).not.toContain('id="seo-static"');
      expect(html).toContain('<div id="root"></div>');
    }
  });

  it('serves the plain app when index.html no longer has the shape the page needs', async () => {
    const broken = new Response(INDEX_HTML.replace('<div id="root"></div>', '<div id="app"></div>'), { headers: SHELL_HEADERS });
    const response = await fakes(broken).run({});
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(await response.text()).not.toContain('id="seo-static"');
  });

  it('passes the shell through untouched when it cannot be read', async () => {
    const response = await fakes(new Response('down', { status: 503 })).run({});
    expect(response.status).toBe(503);
  });
});
