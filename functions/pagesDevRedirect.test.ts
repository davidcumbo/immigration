import { describe, expect, it } from 'vitest';
import { isPagesDevHost, pagesDevRedirect } from './pagesDevRedirect';

describe('pagesDevRedirect: the platform answers on its own hosts only', () => {
  it('sends every *.pages.dev host to immitrip.com with the path and query kept', () => {
    for (const host of ['immi7.pages.dev', '89598302.immi7.pages.dev', 'feat-platform-column.immi7.pages.dev', 'IMMI7.PAGES.DEV']) {
      const response = pagesDevRedirect(new Request(`https://${host}/media/avatars/u/1.webp?v=3`));
      expect(response?.status).toBe(301);
      expect(response?.headers.get('Location')).toBe('https://immitrip.com/media/avatars/u/1.webp?v=3');
    }
  });

  it('redirects the API as well, so the zone protections cannot be skipped through a deployment host', () => {
    const response = pagesDevRedirect(new Request('https://a1b2c3d4.immi7.pages.dev/api/auth/signin', { method: 'POST' }));
    expect(response?.status).toBe(301);
    expect(response?.headers.get('Location')).toBe('https://immitrip.com/api/auth/signin');
  });

  it('leaves the platform hosts alone', () => {
    for (const host of ['immitrip.com', 'www.immitrip.com', 'ads.immitrip.com', 'business.immitrip.com', 'app.immitrip.com', 'pages.dev.immitrip.com']) {
      expect(pagesDevRedirect(new Request(`https://${host}/api/feed/page`))).toBeNull();
      expect(isPagesDevHost(host)).toBe(false);
    }
  });

  it('never carries the pages.dev host into the target', () => {
    const response = pagesDevRedirect(new Request('https://immi7.pages.dev/'));
    expect(response?.headers.get('Location')).toBe('https://immitrip.com/');
  });
});
