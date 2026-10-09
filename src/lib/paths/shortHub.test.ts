import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchShortHub, isInternalPath, safeThumbnail, sanitizeShortHub,
  sectionHref, signalForItem,
} from './shortHub';

const ID = '11111111-aaaa-4a11-9999-abcdefabcdef';
const ID2 = '22222222-bbbb-4a11-9999-abcdefabcdef';

describe('sanitizeShortHub — the response is untrusted', () => {
  it('turns anything malformed into "nothing found"', () => {
    for (const raw of [null, undefined, 'x', 42, [], { found: 'true' }, { found: false }]) {
      expect(sanitizeShortHub(raw)).toEqual({ found: false });
    }
  });

  it('drops items with an unknown type, a bad id, no title, or an unsafe link', () => {
    const hub = sanitizeShortHub({
      found: true,
      basis: 'video',
      sections: [{ key: 'job', items: [
        { t: 'job', id: ID, title: 'Vaga', link: `/jobs/${ID}` },
        { t: 'job', id: 'not-a-uuid', title: 'x', link: '/jobs/x' },
        { t: 'job', id: ID2, title: '', link: `/jobs/${ID2}` },
        { t: 'job', id: ID2, title: 'Evil', link: 'javascript:alert(1)' },
        { t: 'job', id: ID2, title: 'Evil', link: '//evil.example/x' },
        { t: 'job', id: ID2, title: 'Evil', link: 'https://evil.example/x' },
        { t: 'job', id: ID2, title: 'Wrong section', link: '/x' },
      ] }, { key: 'admin_secrets', items: [{ t: 'admin_secrets', id: ID, title: 'x', link: '/x' }] }],
    });
    expect(hub.sections).toHaveLength(1);
    expect(hub.sections![0].items.map((i) => i.id)).toEqual([ID, ID2]);
    expect(hub.sections![0].items.every((i) => i.link.startsWith('/') && !i.link.startsWith('//'))).toBe(true);
  });

  it('keeps an item only in the section of its own type', () => {
    const hub = sanitizeShortHub({ found: true, sections: [{ key: 'job', items: [
      { t: 'business', id: ID, title: 'x', link: '/specialists/x' },
    ] }] });
    expect(hub.sections).toEqual([]);
  });

  it('accepts only https thumbnails', () => {
    expect(safeThumbnail('https://cdn.example/a.jpg')).toBe('https://cdn.example/a.jpg');
    expect(safeThumbnail('http://cdn.example/a.jpg')).toBeUndefined();
    expect(safeThumbnail('data:image/svg+xml,<svg onload=alert(1)>')).toBeUndefined();
    expect(safeThumbnail('javascript:alert(1)')).toBeUndefined();
  });

  it('clips long text and never keeps unexpected fields', () => {
    const hub = sanitizeShortHub({ found: true, sections: [{ key: 'job', items: [
      { t: 'job', id: ID, title: 'x'.repeat(500), link: '/jobs/1', owner: ID2, html: '<b>x</b>' },
    ] }] });
    const item = hub.sections![0].items[0] as unknown as Record<string, unknown>;
    expect((item.title as string).length).toBeLessThanOrEqual(160);
    expect(item.owner).toBeUndefined();
    expect(item.html).toBeUndefined();
  });

  it('rejects a Path with an unsafe slug and a publisher with an unsafe link', () => {
    const hub = sanitizeShortHub({
      found: true,
      path: { path: { id: ID, slug: '../../admin', type: 'x', title_pt: 'x' } },
      publisher: { id: ID, name: 'X', link: 'javascript:alert(1)' },
    });
    expect(hub.path).toBeNull();
    expect(hub.publisher).toBeNull();
  });

  it('defaults an unknown basis to the most modest label', () => {
    expect(sanitizeShortHub({ found: true, basis: 'magic' }).basis).toBe('popular');
  });
});

describe('helpers', () => {
  it('isInternalPath', () => {
    expect(isInternalPath('/jobs/1')).toBe(true);
    expect(isInternalPath('//evil')).toBe(false);
    expect(isInternalPath('/\\evil')).toBe(false);
    expect(isInternalPath('https://x')).toBe(false);
    expect(isInternalPath('/a\nb')).toBe(false);
  });

  it('maps clicks to the existing signal vocabulary', () => {
    expect(signalForItem('job')).toBe('job_view');
    expect(signalForItem('service')).toBe('specialist_view');
    expect(signalForItem('community_group')).toBe('community_view');
    expect(signalForItem('blog_post')).toBe('related_click');
  });

  it('"see all" links carry the destination only where the page filters on it', () => {
    expect(sectionHref('job', 'França')).toBe('/jobs?location=Fran%C3%A7a');
    expect(sectionHref('accommodation', 'França', 'Paris')).toBe('/accommodations?q=Paris');
    // Groups live inside their community, on the Comunidade page.
    expect(sectionHref('community_group', 'França')).toBe('/community');
    expect(sectionHref('short', 'França')).toBeNull();
  });
});

describe('fetchShortHub', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('never asks the network for a malformed id', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchShortHub('../etc', 'token')).toEqual({ found: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('de-duplicates concurrent requests for the same Short', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ found: false }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await Promise.all([fetchShortHub(ID, 't'), fetchShortHub(ID, 't'), fetchShortHub(ID, 't')]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns null (retryable), not "nothing found", when the server fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    expect(await fetchShortHub(ID, 't')).toBeNull();
  });
});
