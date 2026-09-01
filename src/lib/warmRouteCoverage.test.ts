import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { queryKeys } from './queryKeys';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('route-wide warm return coverage', () => {
  const migratedRoutes = [
    '../pages/EventsPage.tsx',
    '../pages/SpecialistsPage.tsx',
    '../pages/ServicesPage.tsx',
    '../pages/ScholarshipsPage.tsx',
    '../pages/CommunityGroupsPage.tsx',
    '../pages/JobsPage.tsx',
    '../pages/AccommodationsPage.tsx',
    '../pages/PostPage.tsx',
    '../pages/CreditsPage.tsx',
    '../pages/EmployeeDashboardPage.tsx',
    '../pages/SpecialistSettingsPage.tsx',
    '../pages/RelationshipsPage.tsx',
  ];

  it.each(migratedRoutes)('%s does not start its route data loader with useState(true)', (path) => {
    expect(read(path)).not.toMatch(
      /const \[(?:is)?loading(?:[A-Z][A-Za-z]*)?,\s*set(?:Is)?Loading[A-Za-z]*\]\s*=\s*useState\(true\)/i,
    );
  });

  it('static education data has no artificial skeleton cycle', () => {
    const source = read('../pages/EducationPage.tsx');
    expect(source).not.toContain('CardSkeleton');
    expect(source).not.toContain('setLoading');
  });

  it('reservations keeps the route shell mounted while sections load', () => {
    const source = read('../pages/MyReservationsPage.tsx');
    expect(source).not.toContain('if (loading || loadingEventRegistrations)');
    expect(source).toContain('<BookingCardSkeleton />');
  });

  it('messages renders an empty snapshot but still reconciles it with the database', () => {
    const source = read('../pages/MessagesPage.tsx');

    expect(source).toContain('const hasCachedSnapshot = cached !== undefined');
    expect(source).toContain('await fetchConversations(user.id, supportId, !hasCachedSnapshot)');
    expect(source).toContain('queryClient.setQueryData(queryKeys.messages.conversations(userId), convs)');
  });

  it('private warm snapshots remain viewer scoped', () => {
    expect(queryKeys.credits.dashboard('user-a')).not.toEqual(queryKeys.credits.dashboard('user-b'));
    expect(queryKeys.admin.page('user-a', 'geral')).not.toEqual(queryKeys.admin.page('user-b', 'geral'));
    expect(queryKeys.admin.relationships('user-a', 'pt')).not.toEqual(
      queryKeys.admin.relationships('user-b', 'pt'),
    );
  });
});
