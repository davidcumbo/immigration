import React from 'react';
import { CommunityManagementPanel } from '../components/community/CommunityManagementPanel';

/**
 * Standalone route for country/city leaders and organizers — the platform
 * admin instead reaches the same panel (embedded) as a tab inside AdminPage.
 * See CommunityManagementPanel for the tab nav, scope picker and RPC-backed
 * permission checks; this file only exists to give that panel its own URL.
 */
export function CommunityManagementPage() {
  return <CommunityManagementPanel />;
}
