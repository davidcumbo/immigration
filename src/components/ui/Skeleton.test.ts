import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  AccommodationCardSkeleton,
  AdminDashboardSkeleton,
  BookingCardSkeleton,
  CommunityGroupSkeleton,
  DashboardSkeleton,
  JobCardSkeleton,
  JourneySkeleton,
  PostSkeleton,
  ServiceCardSkeleton,
  SettingsSkeleton,
  StaticRouteShell,
} from './Skeleton';
import { ProfilePageSkeleton } from '../ProfilePageSkeleton';
import { readSource } from '../../test/readSource';
import { JOURNEY_TABS } from '../../lib/journeyTabs';

const structuralShells = [
  PostSkeleton,
  () => React.createElement(ProfilePageSkeleton, { variant: 'member' }),
  () => React.createElement(ProfilePageSkeleton, { variant: 'specialist' }),
  StaticRouteShell,
  DashboardSkeleton,
  JobCardSkeleton,
  AccommodationCardSkeleton,
  AdminDashboardSkeleton,
  SettingsSkeleton,
  ServiceCardSkeleton,
  CommunityGroupSkeleton,
  JourneySkeleton,
  BookingCardSkeleton,
];

describe('static card shell architecture', () => {
  it.each(structuralShells)('keeps animation off the structural root', (Shell) => {
    const markup = renderToStaticMarkup(React.createElement(Shell));
    const root = markup.match(/^<[^>]+>/)?.[0] ?? '';

    expect(root).toContain('data-static-shell=');
    expect(root).not.toContain('animate-pulse');
    expect(markup).toContain('animate-pulse');
  });

  // The profile shell predated the cartaz layout: a short banner, an avatar on the left and
  // "Seguir"/"Mensagem" buttons the pages no longer have. Both profiles now draw one shell, built
  // from ContactProfileHeader's own pieces, with the tab bar each of them has.
  it.each([['member', 4], ['specialist', 4]] as const)('draws the %s profile with the profile page’s own pieces', (variant, tabs) => {
    const markup = renderToStaticMarkup(React.createElement(ProfilePageSkeleton, { variant }));

    for (const piece of ['contact-profile-page', 'contact-profile-toolbar', 'contact-profile-identity', 'contact-profile-avatar', 'contact-profile-actions', 'contact-profile-tabs']) {
      expect(markup).toContain(piece);
    }
    const bar = markup.match(/<nav class="contact-profile-tabs ui-liquid">([\s\S]*?)<\/nav>/)?.[1] ?? '';
    expect(bar.match(/<button /g)).toHaveLength(tabs);
    expect(bar.match(/disabled=""/g)).toHaveLength(tabs);
    expect(markup).not.toMatch(/Seguir|Mensagem|Publicações/);
    // Under the tabs, the posts as the page draws them: a 3-column grid of square tiles, not feed cards.
    expect(markup).toContain('grid grid-cols-3 gap-[2px]');
    expect(markup.match(/aspect-square/g)).toHaveLength(9);
    expect(markup).not.toContain('post-card');
  });

  // Both profiles draw their posts as square tiles; while they load, the same grid stands in for them
  // (the member's page used to show two feed cards, the specialist's its own copy of the grid).
  it('loads both profiles’ posts in the grid they are drawn in', () => {
    const member = readSource('src/pages/ProfilePage.tsx');
    const specialist = readSource('src/components/BusinessPage.tsx');
    expect(member.match(/loading(Posts|Reposts) \? \(\s*<PostGridSkeleton \/>/g)).toHaveLength(2);
    // Only while no posts are known: a refresh of posts already on screen keeps the grid.
    expect(specialist).toMatch(/loadingPosts && posts\.length === 0 \? \(\s*<PostGridSkeleton \/>/);
    expect(member).not.toContain('<PostSkeleton');
    expect(specialist).not.toContain('<PostSkeleton');
  });

  // A neutral page: no control or label a page might not have (it used to show "Opções" and posts).
  it('draws other routes as a bar and cards, without an options button or posts', () => {
    const markup = renderToStaticMarkup(React.createElement(StaticRouteShell));

    expect(markup).toContain('class="ui-bar"');
    expect(markup).not.toContain('Opções');
    expect(markup).not.toContain('post-card');
    expect(markup).not.toContain('<button');
  });

  it('renders post actions as stable disabled controls', () => {
    const markup = renderToStaticMarkup(React.createElement(PostSkeleton));

    expect(markup).toContain('Curtir');
    expect(markup).toContain('Comentar');
    expect(markup).toContain('Compartilhar');
    expect(markup.match(/disabled/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('uses a page shell instead of a route-level spinner', () => {
    const markup = renderToStaticMarkup(React.createElement(StaticRouteShell));

    expect(markup).toContain('data-static-shell="route"');
    expect(markup).not.toContain('animate-spin');
  });

  // It used to be a pre-redesign dashboard: on a phone, a 30px `ui-segmented` pill stood where the
  // page draws its tabs, and nothing else matched either. It is drawn with the page's own pieces.
  it('draws the Journey page with its own bar, cards and a bar for each of its tabs', () => {
    const markup = renderToStaticMarkup(React.createElement(JourneySkeleton));

    expect(markup).toContain('class="ui-bar"');
    expect(markup).toContain('class="ui-row-title"');
    expect(markup).not.toContain('ui-segmented');
    const strip = markup.match(/<div class="ui-tabstrip[^"]*">([\s\S]*?)<\/div>/)?.[1] ?? '';
    expect(strip.match(/<span /g)).toHaveLength(JOURNEY_TABS.length);
    // Bars inside text are spans, so a paragraph or a heading never holds a div.
    expect(markup).not.toMatch(/<(p|h1|h2)\b[^>]*>(?:(?!<\/\1>).)*<div/s);
  });
});
