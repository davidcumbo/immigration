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
  ProfilePageSkeleton,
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
  // "Seguir"/"Mensagem" buttons the page no longer has. One profile page (a member's and a
  // specialist's alike, since 2026-10-22) draws one shell, built from ContactProfileHeader's own
  // pieces, with the four tabs every profile has.
  it('draws the profile with the profile page’s own pieces', () => {
    const markup = renderToStaticMarkup(React.createElement(ProfilePageSkeleton));

    for (const piece of ['contact-profile-page', 'contact-profile-toolbar', 'contact-profile-identity', 'contact-profile-avatar', 'contact-profile-actions', 'contact-profile-tabs']) {
      expect(markup).toContain(piece);
    }
    const bar = markup.match(/<nav class="contact-profile-tabs ui-liquid">([\s\S]*?)<\/nav>/)?.[1] ?? '';
    expect(bar.match(/<button /g)).toHaveLength(4);
    expect(bar.match(/disabled=""/g)).toHaveLength(4);
    expect(markup).not.toMatch(/Seguir|Mensagem|Publicações/);
    // Three metrics: the rating joins them only once the page knows it is a specialist's.
    expect(markup).not.toContain('contact-profile-metrics-business');
    // Under the tabs, the posts as the page draws them: a 3-column grid of square tiles, not feed cards.
    expect(markup).toContain('grid grid-cols-3 gap-[2px]');
    expect(markup.match(/aspect-square/g)).toHaveLength(9);
    expect(markup).not.toContain('post-card');
  });

  // The profile draws its posts as square tiles; while they load, the same grid stands in for them
  // (the page used to show two feed cards).
  it('loads the profile’s posts in the grid they are drawn in', () => {
    const page = readSource('src/pages/ProfilePage.tsx');
    // Reposts also waits for the reposted Shorts it shows beside the posts.
    expect(page.match(/loading(Posts|Reposts( \|\| loadingRepostedShorts)?) \? \(\s*<PostGridSkeleton \/>/g)).toHaveLength(2);
    expect(page).not.toContain('<PostSkeleton');
    expect(page).toContain('return <ProfilePageSkeleton />;');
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
