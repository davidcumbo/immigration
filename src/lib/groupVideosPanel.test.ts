import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The group chat's video panel, asserted on its source. It used to read every post ever shared
 * to the group — text and author included — on every open of the group, and keep the ones with
 * a YouTube link in the browser.
 */
const PAGE = readSource('src/pages/ChatGroupPage.tsx');
const LOADER = PAGE.slice(PAGE.indexOf('const fetchGroupVideos = async'), PAGE.indexOf('* Maps a raw `messages` row'));

describe('the group video panel', () => {
  it('asks the database for the posts with a video only, a page of them', () => {
    expect(LOADER).toContain('posts!inner (');
    expect(LOADER).toContain(".not('posts.youtube_url', 'is', null)");
    expect(LOADER).toContain('.limit(GROUP_VIDEOS_LIMIT);');
  });

  // The panel shows the videos alone — no outlined card, heading, icon or count badge (the
  // owner, 2026-10-09) — so nothing asks the database to count them any more.
  it('asks for no count: there is no badge to fill', () => {
    expect(LOADER).not.toContain("count: 'exact'");
    expect(PAGE).not.toContain('groupVideosTotal');
  });
});
