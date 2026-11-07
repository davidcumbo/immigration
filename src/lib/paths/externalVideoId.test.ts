/**
 * Video-id extraction against what this platform ACTUALLY stores.
 *
 * `posts.youtube_url` does not hold a URL here — it holds the full <iframe> snippet the
 * author pasted from the video host's share dialog. Every Paths surface depends on getting an id
 * out of that markup: the related rail and the Path page build thumbnails from it, and the
 * Worker's enrichment route resolves it to fetch the video's title.
 *
 * The strings below are copied verbatim from production rows, including the `&amp;`
 * entity-encoded ampersand and the `?si=` share tracker, because those are exactly the
 * details a naive URL parser gets wrong.
 */

import { describe, it, expect } from 'vitest';
import { getExternalVideoId } from '../utils';

/** Verbatim production values from public.posts.youtube_url. */
const STORED_IFRAMES = {
  plain:
    '<iframe width="560" height="315" src="https://www.youtube.com/embed/maMpXu5IXHU?si=pzknBOZBod9HnDCb" title="YouTube video player" frameborder="0" allowfullscreen></iframe>',
  withStartParam:
    '<iframe width="560" height="315" src="https://www.youtube.com/embed/Eussi4IoWTA?si=PslLTEKW1QyTURJe&amp;start=9" title="YouTube video player" frameborder="0" allowfullscreen></iframe>',
  second:
    '<iframe width="560" height="315" src="https://www.youtube.com/embed/jrVgBDPOM7o?si=pQRRtPw-p1WG4F6a" title="YouTube video player" frameborder="0" allowfullscreen></iframe>',
};

describe('getExternalVideoId against stored iframe markup', () => {
  it('extracts the id from an embed iframe, not just from a bare URL', () => {
    expect(getExternalVideoId(STORED_IFRAMES.plain)).toBe('maMpXu5IXHU');
    expect(getExternalVideoId(STORED_IFRAMES.second)).toBe('jrVgBDPOM7o');
  });

  it('stops at the query string rather than swallowing the share tracker', () => {
    // `?si=` is appended by the video host's share dialog. Including it would produce a broken
    // thumbnail URL and an oEmbed lookup for a video that does not exist.
    expect(getExternalVideoId(STORED_IFRAMES.plain)).not.toContain('si=');
  });

  it('handles an entity-encoded ampersand in a timestamped embed', () => {
    // `&amp;start=9` is how the ampersand survives being stored as HTML. The id must come
    // back clean regardless of what follows it.
    expect(getExternalVideoId(STORED_IFRAMES.withStartParam)).toBe('Eussi4IoWTA');
  });

  it('still handles the ordinary URL forms', () => {
    expect(getExternalVideoId('https://www.youtube.com/watch?v=maMpXu5IXHU')).toBe('maMpXu5IXHU');
    expect(getExternalVideoId('https://youtu.be/maMpXu5IXHU')).toBe('maMpXu5IXHU');
    expect(getExternalVideoId('https://www.youtube.com/embed/maMpXu5IXHU')).toBe('maMpXu5IXHU');
  });

  it('returns null rather than a wrong id for unusable input', () => {
    // A null here means "no thumbnail, no enrichment" — which the UI handles. A wrong id
    // would mean showing one video's thumbnail on another's card.
    expect(getExternalVideoId('')).toBeNull();
    expect(getExternalVideoId('<p>no video here</p>')).toBeNull();
    expect(getExternalVideoId('https://vimeo.com/12345678')).toBeNull();
    // Ids are exactly 11 characters; anything else is not one.
    expect(getExternalVideoId('https://www.youtube.com/embed/tooshort')).toBeNull();
  });
});
