import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as api from '../../lib/communityClient';
import type { CommunityContext } from '../../lib/communityPermissions';
import { sensitiveQueryOptions } from '../../lib/queryOptions';

// Query keys are scoped by country/city so switching scope never reuses another
// scope's cached rows — which also means a revoked leader's stale cache is
// dropped as soon as their context resolves to a different (or empty) scope.
//
// Not migrated to the centralized `queryKeys` factory: this module already IS
// a centralized, purpose-built factory for this domain (every hook lives here,
// one KEY constant, one shared invalidation), and country/city — not a caller
// id — is the correct identity for this data. Two leaders authorized for the
// same country/city legitimately see the same shared operational view, the
// same way `queryKeys.bookings.forBusiness` is scoped by business, not viewer.
//
// `sensitiveQueryOptions()` is applied below to the reads that had no explicit
// timing (they inherited the old 10-minute global default, now 60s) — private,
// role-gated data should leave memory in 5 minutes (sensitiveGcTime), not sit
// for the general 30-minute default. The three hooks that already set their
// own staleTime (useCommunityContext: 0, useCommunityEventParticipants /
// useCommunityContributions: 30s) keep those deliberate values untouched, and
// every hook's explicit `retry: false` is preserved — this domain's own reasoned
// choice (permission failures should surface immediately, not retry) takes
// precedence over the shared smart-retry classification.
const KEY = 'community-management';

export function useCommunityContext() {
  return useQuery<CommunityContext>({
    queryKey: [KEY, 'context'],
    queryFn: api.fetchCommunityContext,
    // Authorization must not be served from a stale cache: a role change has to
    // take effect on the next page load, not 10 minutes later.
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: true,
    retry: false,
  });
}

export function useCommunityOverview(countryId: string | null, city: string | null, enabled = true) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'overview', countryId, city],
    queryFn: () => api.fetchOverview(countryId, city),
    enabled,
    retry: false,
  });
}

export function useCommunityMembers(query: api.MemberQuery | null) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'members', query],
    queryFn: () => api.fetchMembers(query as api.MemberQuery),
    enabled: !!query?.countryId,
    retry: false,
  });
}

export function useCommunityMemberDetail(
  userId: string | null,
  countryId: string | null,
  city: string | null,
) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'member', userId, countryId, city],
    queryFn: () => api.fetchMemberDetail(userId as string, countryId as string, city),
    enabled: !!userId && !!countryId,
    retry: false,
  });
}

export function useCommunityTeam(countryId: string | null, city: string | null, enabled = true) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'team', countryId, city],
    queryFn: () => api.fetchTeam(countryId as string, city),
    enabled: enabled && !!countryId,
    retry: false,
  });
}

export function useCommunityCities(countryId: string | null, enabled = true) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'cities', countryId],
    queryFn: () => api.fetchCities(countryId as string),
    enabled: enabled && !!countryId,
    retry: false,
  });
}

export function useCommunityEvents(
  input: Parameters<typeof api.fetchEvents>[0],
  enabled = true,
) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'events', input],
    queryFn: () => api.fetchEvents(input),
    enabled,
    retry: false,
  });
}

export function useCommunityEventParticipants(eventId: string | null, status: string | null) {
  return useQuery({
    queryKey: [KEY, 'participants', eventId, status],
    queryFn: () => api.fetchEventParticipants({ eventId: eventId as string, status, limit: 200 }),
    enabled: !!eventId,
    staleTime: 30_000,
    retry: false,
  });
}

export function useCommunityPendingRequests(
  input: Parameters<typeof api.fetchPendingParticipations>[0],
  enabled = true,
) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'pending-requests', input],
    queryFn: () => api.fetchPendingParticipations(input),
    enabled,
    retry: false,
  });
}

export function useCommunityContributions(
  input: Parameters<typeof api.fetchContributions>[0],
  enabled = true,
) {
  return useQuery({
    queryKey: [KEY, 'contributions', input],
    queryFn: () => api.fetchContributions(input),
    enabled,
    staleTime: 30_000,
    retry: false,
  });
}

export function useCommunityContributionTotals(
  input: Parameters<typeof api.fetchContributionTotals>[0],
  enabled = true,
) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'contribution-totals', input],
    queryFn: () => api.fetchContributionTotals(input),
    enabled,
    retry: false,
  });
}

export function useCommunityIncidents(
  input: Parameters<typeof api.fetchIncidents>[0] | null,
  enabled = true,
) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'incidents', input],
    queryFn: () => api.fetchIncidents(input as Parameters<typeof api.fetchIncidents>[0]),
    enabled: enabled && !!input?.countryId,
    retry: false,
  });
}

export function useCommunityReports(
  input: Parameters<typeof api.fetchReports>[0] | null,
  enabled = true,
) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'reports', input],
    queryFn: () => api.fetchReports(input as Parameters<typeof api.fetchReports>[0]),
    enabled: enabled && !!input?.countryId,
    retry: false,
  });
}

export function useCommunityCommunications(
  input: Parameters<typeof api.fetchCommunications>[0] | null,
  enabled = true,
) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'communications', input],
    queryFn: () => api.fetchCommunications(input as Parameters<typeof api.fetchCommunications>[0]),
    enabled: enabled && !!input?.countryId,
    retry: false,
  });
}

export function useCommunityAudit(
  input: Parameters<typeof api.fetchAudit>[0],
  enabled = true,
) {
  return useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [KEY, 'audit', input],
    queryFn: () => api.fetchAudit(input),
    enabled,
    retry: false,
  });
}

/** Every mutation invalidates the whole module: role, status and incident
 *  changes ripple through the overview, team and audit views at once. */
function useCommunityMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [KEY] }),
  });
}

export const useAssignRole = () => useCommunityMutation(api.assignRole);
export const useRevokeRole = () => useCommunityMutation(api.revokeRole);
export const useSetMemberStatus = () => useCommunityMutation(api.setMemberStatus);
export const useCreateIncident = () => useCommunityMutation(api.createIncident);
export const useUpdateIncident = () => useCommunityMutation(api.updateIncident);
export const useCreateReport = () => useCommunityMutation(api.createReport);
export const useSendCommunication = () => useCommunityMutation(api.sendCommunication);
export const useReviewParticipation = () => useCommunityMutation(api.reviewParticipation);
export const useVoidContribution = () => useCommunityMutation(api.voidContribution);
