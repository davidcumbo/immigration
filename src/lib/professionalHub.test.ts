import { describe, expect, it } from 'vitest';
import {
  CLIENT_STAGES, HUB_SECTIONS, hubQueryKeys, hubStageLabelKey, isHubSection, isPublishingSpecialist,
  type HubBusinessProfile,
} from './professionalHub';
import { SPECIALIST_SUMMARY_COLUMNS } from './specialistProfile';
import { fillCopy } from './bookingTime';
import en from './i18n/locales/en';
import pt from './i18n/locales/pt';
import fr from './i18n/locales/fr';
import es from './i18n/locales/es';
import { legacySection } from '../pages/ProfessionalHub';
import { readSource } from '../test/readSource';

describe('the owner’s page row', () => {
  const SOURCE = readSource('src/lib/professionalHub.ts');

  it('reads the shared specialist summary, plus the mirrored identity the Hub header still draws', () => {
    expect(SOURCE).toContain('const HUB_BUSINESS_PROFILE_SELECT = `${SPECIALIST_SUMMARY_COLUMNS}, name, business_name, logo_url` as const;');
    expect(SOURCE).toContain('.select(HUB_BUSINESS_PROFILE_SELECT)');
    expect(SOURCE).toContain('export interface HubBusinessProfile extends SpecialistSummary {');
    // The editor and the notice read these from the same row.
    for (const column of ['categories', 'continent_id', 'country_id', 'email', 'phone', 'admin_message', 'deactivated_until']) {
      expect(SPECIALIST_SUMMARY_COLUMNS.split(', ')).toContain(column);
    }
  });

  it('keeps the one cache entry the dashboard, the Hub, the blog composer, the profile and its editor share', () => {
    expect(SOURCE).toContain("queryKey: ['business-profile', user?.id],");
  });

  it('publishes articles only with an approved page', () => {
    const page = (status: string | null): HubBusinessProfile => ({
      id: 'b1', owner_id: 'u1', public_id: null, status, categories: null, category: null, address: null, email: null, phone: null,
      continent_id: null, country_id: null, is_verified: null, admin_message: null, deactivated_until: null,
      name: null, business_name: null, logo_url: null,
    });
    expect(isPublishingSpecialist(page('active'))).toBe(true);
    expect(isPublishingSpecialist(page('pending'))).toBe(false);
    expect(isPublishingSpecialist(null)).toBe(false);
    expect(isPublishingSpecialist(undefined)).toBe(false);
  });
});

describe('hub sections', () => {
  it('exposes exactly the ten workspace sections, with Horário beside Agenda and Panfilo.ai after Serviços (Análises lives on Overview)', () => {
    expect([...HUB_SECTIONS]).toEqual([
      'overview', 'clients', 'schedule', 'availability', 'services', 'panfilo', 'messages',
      'content', 'finance', 'mypage',
    ]);
    expect(isHubSection('analytics')).toBe(false);
  });

  it('opens Modo PANFILO.ai from the URL, as ?section=panfilo', () => {
    expect(isHubSection('panfilo')).toBe(true);
  });

  it('opens Horário from the URL, as ?section=availability', () => {
    expect(isHubSection('availability')).toBe(true);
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

describe('leaving a section with unsaved edits', () => {
  it('names the section that holds the edits, in every language — the Horário and Panfilo.ai share the dialog', () => {
    for (const [language, dictionary] of Object.entries({ en, pt, fr, es })) {
      expect(dictionary.hubLeaveMessage, language).toContain('{section}');
      const filled = fillCopy(dictionary.hubLeaveMessage, { section: 'Panfilo.ai' });
      expect(filled, language).toContain('Panfilo.ai');
      expect(filled, language).not.toContain('{');
      expect(filled, language).not.toMatch(/hor[áa]rio|availability|horaire/i);
    }
    // The Hub fills it with the section it is leaving: the one that reported the edits.
    expect(readSource('src/pages/ProfessionalHub.tsx'))
      .toContain("message={fillCopy(t('hubLeaveMessage'), { section: t(meta.labelKey) || meta.fallback })}");
  });
});
