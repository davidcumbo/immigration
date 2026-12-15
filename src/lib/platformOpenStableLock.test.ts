import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Platform open/scroll thrash must not return (owner, 2026-12-09).
 * Source-level locks for the patterns already closed page-by-page.
 */

const ROOT = join(__dirname, '..');

function walkTs(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.endsWith('.test.ts') || name.endsWith('.test.tsx')) continue;
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) walkTs(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

function rel(path: string): string {
  return relative(join(ROOT, '..'), path).replace(/\\/g, '/');
}

describe('platform open-stable locks', () => {
  const files = walkTs(ROOT);

  it('Feed keeps splash latch + rails freeze + durable load-more', () => {
    const feed = readFileSync(join(ROOT, 'components/Feed.tsx'), 'utf8');
    expect(feed).toContain('openRailsFrozen');
    expect(feed).toContain('bootSplashLatched');
    expect(feed).toContain('activeLoadMoreRef');
    expect(feed).not.toMatch(/\}, \[session, feed\.status, feed\.items\]/);
    expect(feed).not.toMatch(/\}, \[activeLoadMore, feed\.status\]/);
  });

  it('boot splash marks released before the hide rAF so churn cannot re-queue', () => {
    const splash = readFileSync(join(ROOT, 'lib/bootSplash.ts'), 'utf8');
    // noteSplashConsumed() then double-rAF → dismissSplashLayers (canvas paint
    // clears only after the fade, never under a still-opaque splash).
    expect(splash).toMatch(
      /released = true;\s*holdArmed = false;\s*(?:noteSplashConsumed\(\);\s*)?requestAnimationFrame/,
    );
    expect(splash).toContain('dismissSplashLayers');
    expect(splash).toContain('nativeHold');
    expect(splash).toMatch(/clearSplashCanvasPaint\(\);\s*clearStandaloneBootFlag\(\);\s*paintNativeOnce/);
  });

  it('no list IntersectionObserver effect still depends on *.length', () => {
    const offenders: string[] = [];
    const pattern = /IntersectionObserver\([\s\S]{0,800}?\}, \[([^\]]*\.length[^\]]*)\]/g;
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      let match: RegExpExecArray | null;
      pattern.lastIndex = 0;
      while ((match = pattern.exec(src))) {
        const deps = match[1];
        // Suggestion rails that disconnect on first hit are LOW risk; still flag length+load patterns.
        if (/\b(views|conversations|notifications|comments|messages|rows|posts|items|people|communities)\.length\b/.test(deps)) {
          offenders.push(`${rel(file)} deps=[${deps.trim()}]`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('no list IntersectionObserver effect still depends on a loading flip', () => {
    const offenders: string[] = [];
    const pattern = /IntersectionObserver\([\s\S]{0,900}?\}, \[([^\]]*loading[^\]]*)\]/g;
    for (const file of files) {
      const src = readFileSync(file, 'utf8');
      let match: RegExpExecArray | null;
      pattern.lastIndex = 0;
      while ((match = pattern.exec(src))) {
        const deps = match[1];
        if (/\b(loading|loadingMore|isFetchingNextPage|isFetchingMore)\b/.test(deps)) {
          offenders.push(`${rel(file)} deps=[${deps.trim()}]`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('Profile and Organization do not keepPreviousData across entity switches', () => {
    const profile = readFileSync(join(ROOT, 'pages/ProfilePage.tsx'), 'utf8');
    const org = readFileSync(join(ROOT, 'pages/OrganizationPage.tsx'), 'utf8');
    expect(profile).not.toContain('placeholderData: keepPreviousData');
    expect(org).not.toContain('placeholderData: keepPreviousData');
  });

  it('directory keepPreviousData is search-only', () => {
    const directory = readFileSync(join(ROOT, 'hooks/useDirectoryList.ts'), 'utf8');
    expect(directory).toContain('placeholderData: searching ? keepPreviousData : undefined');
  });

  it('Shorts keyboard seating uses scrollTop only', () => {
    const shorts = readFileSync(join(ROOT, 'components/shorts/ShortsFeed.tsx'), 'utf8');
    expect(shorts).toContain('root.scrollTop = node.offsetTop - first.offsetTop');
    expect(shorts).not.toMatch(/scrollToIndex[\s\S]{0,400}scrollIntoView\(/);
  });

  it('Messages and topic chat follow live appends only near the end', () => {
    const messages = readFileSync(join(ROOT, 'pages/MessagesPage.tsx'), 'utf8');
    const topic = readFileSync(join(ROOT, 'pages/ChatGroupPage.tsx'), 'utf8');
    expect(messages).toContain('scrollHeight - node.scrollTop - node.clientHeight > slack');
    expect(topic).toContain('scrollHeight - node.scrollTop - node.clientHeight > slack');
    expect(topic).toContain('highlightSeatedRef');
    expect(topic).toContain('pinNewestOnOpenRef');
    expect(messages).toContain('pinNewestOnOpenRef');
  });

  it('Dashboard support chat pins on open then follows near the end', () => {
    const dash = readFileSync(join(ROOT, 'pages/Dashboard.tsx'), 'utf8');
    expect(dash).toContain('pinSupportOnOpenRef');
    expect(dash).toContain('scrollHeight - log.scrollTop - log.clientHeight > slack');
  });

  it('Search genre observer is durable across reveal bumps', () => {
    const search = readFileSync(join(ROOT, 'pages/SearchPage.tsx'), 'utf8');
    expect(search).toContain('revealNextGenreRef');
    expect(search).toContain('[genreRevealDone, urlQuery]');
    expect(search).not.toContain('[revealNextGenre, revealedGenreCount, genreQueue.length]');
  });

  it('Business Panfilo pins on open then follows near the end via scrollTop', () => {
    const panfilo = readFileSync(join(ROOT, 'business/panfilo/PanfiloPage.tsx'), 'utf8');
    expect(panfilo).toContain('pinNewestOnOpenRef');
    expect(panfilo).toContain('scrollHeight - node.scrollTop - node.clientHeight > slack');
    expect(panfilo).toContain('node.scrollTop = node.scrollHeight');
    expect(panfilo).not.toMatch(/end\.current\?\.scrollIntoView/);
  });

  it('Profile story sequence keeps a durable ResizeObserver across length growth', () => {
    const sequence = readFileSync(join(ROOT, 'components/ProfileStorySequence.tsx'), 'utf8');
    expect(sequence).toContain('new ResizeObserver(() => { updateNav(); })');
    expect(sequence).toMatch(/observer\.observe\(el\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[\]\)/);
    expect(sequence).not.toMatch(
      /new ResizeObserver\(\(\) => \{ updateNav\(\); \}\);[\s\S]{0,200}\}, \[stories\.length, hasMore, onNeedMore\]/,
    );
  });

  it('CommentSection load-more observer ignores loading flips', () => {
    const comments = readFileSync(join(ROOT, 'components/CommentSection.tsx'), 'utf8');
    expect(comments).toContain('loadingHeadRef');
    expect(comments).toMatch(
      /observer\.observe\(sentinel\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[hasMore, postId\]/,
    );
    expect(comments).not.toMatch(
      /observer\.observe\(sentinel\);\s*return \(\) => observer\.disconnect\(\);\s*\}, \[hasMore, loading\]/,
    );
    // Durable sentinel (not nested only inside comments.length > 0).
    expect(comments).toContain('data-comment-sentinel');
  });
});
