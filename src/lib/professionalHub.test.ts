import { describe, expect, it } from 'vitest';
import {
  CLIENT_STAGES, HUB_SECTIONS, formatBookingSlot, hubQueryKeys, hubStageLabelKey, isHubSection,
} from './professionalHub';
import { legacySection } from '../pages/ProfessionalHub';

describe('hub sections', () => {
  it('exposes exactly the nine workspace sections', () => {
    expect([...HUB_SECTIONS]).toEqual([
      'overview', 'clients', 'schedule', 'services', 'messages',
      'content', 'finance', 'analytics', 'mypage',
    ]);
  });

  it('accepts only known sections from the URL', () => {
    expect(isHubSection('clients')).toBe(true);
    expect(isHubSection('finance')).toBe(true);
    // A hand-edited or stale ?section= must not select anything.
    expect(isHubSection('professional')).toBe(false);
    expect(isHubSection('')).toBe(false);
    expect(isHubSection(null)).toBe(false);
    expect(isHubSection(undefined)).toBe(false);
  });
});

describe('legacy route migration', () => {
  it('maps the old professional sub-tabs onto Hub sections', () => {
    expect(legacySection('professional', 'services')).toBe('services');
    expect(legacySection('professional', 'bookings')).toBe('schedule');
    expect(legacySection('professional', 'menu')).toBe('mypage');
  });

  it('falls back to overview for the bare professional tab', () => {
    expect(legacySection('professional', null)).toBe('overview');
    expect(legacySection('professional', 'nonsense')).toBe('overview');
  });

  it('ignores the personal dashboard tab', () => {
    expect(legacySection('user', 'bookings')).toBe('overview');
    expect(legacySection(null, null)).toBe('overview');
  });
});

describe('client stages', () => {
  it('uses stable identifiers, not display labels', () => {
    expect([...CLIENT_STAGES]).toEqual([
      'new_lead', 'contacted', 'scheduled', 'active',
      'waiting_documents', 'in_progress', 'completed', 'archived',
    ]);
  });

  it('resolves every stage to its own translation key', () => {
    const keys = CLIENT_STAGES.map(hubStageLabelKey);
    expect(new Set(keys).size).toBe(CLIENT_STAGES.length);
    expect(keys.every((k) => k.startsWith('hubStage'))).toBe(true);
  });

  it('degrades to a real key for an unknown stage rather than rendering raw data', () => {
    expect(hubStageLabelKey('something_new')).toBe('hubStageActive');
  });
});

describe('query keys', () => {
  it('scopes every cache entry to the viewer', () => {
    // Two professionals sharing a browser profile must never read each other's
    // cached CRM data out of the query cache.
    expect(hubQueryKeys.overview('user-a')).not.toEqual(hubQueryKeys.overview('user-b'));
    expect(hubQueryKeys.clients('user-a', null, '')).not.toEqual(
      hubQueryKeys.clients('user-b', null, ''),
    );
    expect(hubQueryKeys.clientDetail('user-a', 'c1')).not.toEqual(
      hubQueryKeys.clientDetail('user-b', 'c1'),
    );
  });

  it('separates stage and search filters', () => {
    expect(hubQueryKeys.clients('u', 'active', '')).not.toEqual(
      hubQueryKeys.clients('u', 'archived', ''),
    );
    expect(hubQueryKeys.clients('u', null, 'ana')).not.toEqual(
      hubQueryKeys.clients('u', null, 'bea'),
    );
  });
});

describe('booking slot formatting', () => {
  it('renders the stored wall-clock time, not a zone-shifted one', () => {
    // Shifting these into the viewer's zone would move an appointment the
    // professional agreed in local time.
    expect(formatBookingSlot('2026-09-26', '05:00:00')).toBe('2026-09-26 · 05:00');
  });

  it('handles a missing time and a missing date', () => {
    expect(formatBookingSlot('2026-09-26', null)).toBe('2026-09-26');
    expect(formatBookingSlot(null, '05:00:00')).toBe('—');
  });
});
