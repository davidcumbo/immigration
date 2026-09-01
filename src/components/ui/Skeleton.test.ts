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
  ProfileSkeleton,
  ServiceCardSkeleton,
  SettingsSkeleton,
  StaticRouteShell,
} from './Skeleton';

const structuralShells = [
  PostSkeleton,
  ProfileSkeleton,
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

  it('renders the profile structure and safe actions before remote data exists', () => {
    const markup = renderToStaticMarkup(React.createElement(ProfileSkeleton));

    expect(markup).toContain('Seções do perfil');
    expect(markup).toContain('Publicações');
    expect(markup).toContain('Seguir');
    expect(markup).toContain('disabled');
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
});
