import type { CommunityContext } from '../../lib/communityPermissions';

/** The scope the page is currently looking at. Always derived from the
 *  server-issued context plus (for a Global Admin) an explicit country choice —
 *  never taken straight from the URL without the server re-validating it. */
export interface CommunityScopeState {
  countryId: string | null;
  countryName: string | null;
  city: string | null;
}

export interface CommunityTabProps {
  context: CommunityContext;
  scope: CommunityScopeState;
}
