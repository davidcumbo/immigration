import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Locks the specialist panel Creator Dashboard organisation: every section from the
 * reference screens must stay on Overview, with coloured week rings and mode tokens
 * on the dash kit (Escuro / Claro / Pink keep readable blues, purples and pinks).
 */
describe('specialist Creator Dashboard layout', () => {
  const overview = readFileSync(new URL('./OverviewSection.tsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../../dashboard/dashboard.css', import.meta.url), 'utf8');

  it('keeps the Analytics / Content / Community / Services / Monetize / Other organisation', () => {
    expect(overview).toContain('hub-creator-analytics');
    expect(overview).toContain('hub-creator-content');
    expect(overview).toContain('hub-creator-community');
    expect(overview).toContain('hub-creator-services');
    expect(overview).toContain('hub-creator-monetize');
    expect(overview).toContain('hubCreatorThisWeek');
    expect(overview).toContain('hubCreatorOther');
    expect(overview).toContain('dash-creator-week');
    expect(overview).toContain('dash-creator-metrics');
    expect(overview).toContain('dash-creator-content');
    expect(overview).toContain('dash-creator-rail');
    expect(overview).toContain('dash-creator-other');
    expect(overview).toContain("tone: 'blue'");
    expect(overview).toContain("tone: 'purple'");
    expect(overview).toContain("tone: 'pink'");
    expect(overview).toContain('posts_this_week');
    expect(overview).toContain('views_28d');
    expect(overview).toContain('unanswered_comment_rows');
    expect(overview).toContain('appointments_this_week');
    expect(overview).toContain('hubCreatorWeekBookings');
    expect(overview).toContain('WEEK_GOALS');
    expect(overview).toContain('latest_post');
  });

  it('defines Creator colours for dark, light and pink looks', () => {
    expect(css).toContain('--dash-blue:');
    expect(css).toContain('--dash-purple:');
    expect(css).toContain('--dash-pink:');
    expect(css).toContain(':root[data-theme="light"] .dash');
    expect(css).toContain(':root[data-mode="pink"] .dash');
    expect(css).toMatch(/:root\[data-theme="light"\][\s\S]*--dash-blue:/);
    expect(css).toMatch(/:root\[data-mode="pink"\][\s\S]*--dash-pink:/);
    expect(css).toContain('.dash-ring-fill--blue');
    expect(css).toContain('.dash-creator-period[aria-pressed="true"]');
    expect(css).toContain('color-mix(in srgb, var(--dash-muted) 55%, var(--dash-text))');
    expect(css).toContain('.dash-creator-week .dash-ring-track');
    expect(css).toContain('.dash-creator-metric');
    expect(css).toContain('background: var(--dash-tile)');
    expect(css).toContain(':root[data-theme="light"] .dash-creator-metric');
    expect(css).toContain('background: var(--dash-card)');
  });

  it('keeps panel tool search wired for Monetize / Other', () => {
    expect(overview).toContain('toolQuery');
    expect(overview).toContain('visibleMonetize');
    expect(overview).toContain('visibleOther');
  });

  it('previews the latest post as a real PostCard shell (author • time + feed-post-face), Short cover, no buttons or side chrome', () => {
    expect(overview).toContain('hubLatestPostPreview');
    expect(overview).toContain("latestPreview?.kind === 'image'");
    expect(overview).toContain("latestPreview?.kind === 'video'");
    expect(overview).toContain("latestPreview?.kind === 'text'");
    expect(overview).toContain("latestPreview?.kind === 'short'");
    expect(overview).toContain('fetchPlaybackTokens');
    expect(overview).toContain('shortMediaUrl');
    expect(overview).toContain('feed-post-face');
    expect(overview).toContain('aspect-[4/5]');
    expect(overview).toContain('formatRelativeTime(latest.created_at');
    expect(overview).toContain('dash-creator-latest-badge');
    expect(overview).not.toContain('mediaSrc(latest.image_url)');
    expect(overview).not.toContain('dash-creator-stack');
    expect(overview).not.toContain('contentStack');
    expect(overview).not.toContain('Globe2');
    expect(overview).not.toContain('dash-creator-latest-foot');
    expect(css).toContain('dash-creator-latest-face');
    expect(css).toContain('background: transparent');
    expect(css).not.toContain('dash-creator-stack-card');
    expect(css).not.toContain('.dash-creator-latest-foot');
  });
});

