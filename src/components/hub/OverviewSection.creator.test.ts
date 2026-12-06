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
    expect(overview).toContain('stories: 20');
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
    // Platform card fill (not recessed tile); orange/blue/purple/pink accents stay on rings/icons.
    expect(css).toMatch(/\.dash-creator-metric \{[\s\S]*?background: var\(--dash-card\)/);
    expect(css).toContain('--dash-accent:');
    expect(css).toContain('.dash-ring-fill--blue');
    expect(css).toContain('.dash-creator-rail-icon--purple');
  });

  it('keeps panel tool search wired for Monetize / Other', () => {
    expect(overview).toContain('toolQuery');
    expect(overview).toContain('visibleMonetize');
    expect(overview).toContain('visibleOther');
  });

  it('hosts Análises tools on the main panel without repeating Views / Engagement / Companions', () => {
    expect(overview).toContain('dash-creator-analytics-extra');
    expect(overview).toContain('hubBookingsByMonth');
    expect(overview).toContain('hubDashConfirmRate');
    expect(overview).toContain('hubFunnel');
    expect(overview).toContain('DashBars');
    expect(overview).toContain('DashMeter');
    expect(overview).toContain('monthBars');
    expect(overview).toContain('confirmedShare');
    expect(overview).toContain('funnelTop');
    // Rating sits under the specialist name (badge beside the name); no Avalição card / no Companheiros under the name.
    expect(overview).toContain('dash-creator-rating');
    expect(overview).toContain('VerifiedBadge');
    expect(overview).toContain('hubReviews');
    expect(overview).toContain("onNavigate('mypage')");
    expect(overview).not.toContain('dash-creator-profile-name" onClick={() => navigate(publicHref)}');
    expect(overview).not.toContain('dash-creator-followers');
    expect(overview).not.toMatch(/dash-creator-analytics-extra[\s\S]*hubRating/);
    // Pending is only a funnel row, not a standalone card above Marcações por mês.
    expect(overview).not.toContain('dash-creator-metric--pending');
    expect(overview.indexOf('hubBookingsByMonth')).toBeLessThan(overview.indexOf('bookingStatusPending'));
    // Funnel starts at Clientes — Companheiros only in period metrics / content stack.
    const funnelBlock = overview.slice(overview.indexOf('const funnel = ['), overview.indexOf('] as const;', overview.indexOf('const funnel = [')));
    expect(funnelBlock).toContain('hubFunnelClients');
    expect(funnelBlock).not.toContain('hubFunnelFollowers');
    // Keep the block before Última publicação (content section).
    expect(overview.indexOf('dash-creator-analytics-extra')).toBeLessThan(overview.indexOf('hub-creator-content'));
    expect(css).toContain('.dash-creator-analytics-extra');
    expect(css).toContain('.dash-creator-rating');
    expect(css).not.toContain('.dash-creator-metric--pending');
    expect(css).not.toContain('.dash-creator-followers');
  });

  it('keeps compact Latest post beside Views / engagement / follows cards (no earnings, Short cover, no action buttons)', () => {
    expect(overview).toContain('HubLatestPostFace');
    expect(overview).toContain('hubLatestPostPreview');
    expect(overview).toContain('fetchPlaybackTokens');
    expect(overview).toContain('contentStack');
    expect(overview).toContain('dash-creator-stack');
    expect(overview).toContain('dash-creator-latest-foot');
    expect(overview).toContain('Globe2');
    expect(overview).toContain('hubCreatorViews');
    expect(overview).toContain('hubCreatorEngagement');
    expect(overview).toContain('hubFunnelFollowers');
    expect(overview).not.toMatch(/contentStack = \[[\s\S]*?hubCreatorApproxEarnings/);
    expect(overview).not.toContain('mediaSrc(latest.image_url)');
    expect(overview).not.toContain('GroupContentComment');
    expect(overview).not.toContain('MoreHorizontal');
    expect(css).toContain('dash-creator-latest-face');
    expect(css).toContain('dash-creator-latest-face--post');
    expect(css).toContain('dash-creator-stack-card');
    expect(css).toContain('.dash-creator-latest-foot');
    expect(css).toContain('grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr)');
    expect(css).toContain('aspect-ratio: 9 / 16');
    expect(css).toContain('repeat(3, minmax(0, 1fr))');
  });
});

describe('HubLatestPostFace', () => {
  const face = readFileSync(new URL('./HubLatestPostFace.tsx', import.meta.url), 'utf8');

  it('draws non-short posts with the feed PostCover / feed-post-face, not a remorphed caption strip', () => {
    expect(face).toContain('PostCoverView');
    expect(face).toContain('feed-post-face');
    expect(face).toContain('aspect-[4/5]');
    expect(face).toContain('isPickedCover');
    expect(face).toContain('useCanvasEntry');
    expect(face).not.toContain('dash-creator-latest-caption');
  });

  it('keeps Shorts as cover-only with a play badge', () => {
    expect(face).toContain("kind === 'short'");
    expect(face).toContain('shortMediaUrl');
    expect(face).toContain('dash-creator-latest-badge');
    expect(face).toContain('dash-creator-latest-media--short');
  });
});




