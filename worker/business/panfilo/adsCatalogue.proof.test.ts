/**
 * Concrete proof: what Panfilo Ads tools show for The Kubiiko / YO catalogue shape
 * (live DB 2026-11-09: 4 campaigns, 2 creatives, 4 ads; active_campaigns = 0).
 */
import { describe, expect, it } from 'vitest';
import { BUSINESS_TOOL_DEFINITIONS, businessToolsFor } from './tools';

const ACCOUNT = '7f96795c-016c-4986-8193-6d9b5ff902c2';

describe('Panfilo Ads catalogue proof (YO / The Kubiiko)', () => {
  it('offers the full Ads read+write set when ads product is on', () => {
    expect(businessToolsFor({ ads: true }).map((tool) => tool.name)).toEqual([
      'get_ads_overview',
      'list_ads_campaigns',
      'list_ads',
      'save_campaign_draft',
      'list_ads_creatives',
      'get_ads_campaign',
      'save_creative_draft',
      'attach_creatives_to_campaign',
      'submit_campaign_draft',
      'list_ads_ad_sets',
      'list_ads_leads',
      'get_ads_report',
      'get_ads_billing',
      'list_ads_team',
      'get_ads_account',
      'pause_ads_campaign',
      'withdraw_ads_campaign',
      'change_ads_campaign_budget',
      'update_ads_campaign',
      'update_ads_creative',
      'link_ads_account',
      'unlink_ads_account',
      'request_ads_verification',
      'get_community_pulse',
      'get_audience_insights',
      'list_emigration_cases',
      'get_emigration_case',
      'list_pending_case_approvals',
      'search_emigration_regulations',
      'get_case_desk',
      'open_case_from_lead',
      'queue_case_draft',
      'search_regulations',
      'get_case',
      'create_case',
      'extract_document',
      'validate_document',
      'request_document',
      'generate_form_draft',
      'check_deadlines',
      'search_flights',
      'search_hotels',
      'create_booking_draft',
      'send_client_message',
      'create_invoice',
      'request_payment',
      'create_calendar_event',
      'escalate_to_human',
    ]);
  });

  it('ad-set audience projection keeps targeting countries without personal data', () => {
    const tool = BUSINESS_TOOL_DEFINITIONS.find((entry) => entry.name === 'list_ads_ad_sets')!;
    const projected = tool.forModel!([{
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Set A',
      placement_mode: 'AUTO',
      placements: [],
      billing_event: 'CPM',
      frequency_cap_per_day: 3,
      ad_count: 2,
      campaign: { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'GTV', status: 'DRAFT' },
      targeting: { destination_countries: ['PT', 'ES'], contexts: ['RELOCATION'] },
    }]) as { ad_sets: Array<{ campaign_name: string | null; destination_countries: string[] }> };
    expect(projected.ad_sets[0]).toMatchObject({
      campaign_name: 'GTV',
      destination_countries: ['PT', 'ES'],
    });
  });

  it('team projection never exposes member names', () => {
    const tool = BUSINESS_TOOL_DEFINITIONS.find((entry) => entry.name === 'list_ads_team')!;
    const projected = tool.forModel!({
      members: [
        { user_id: '11111111-1111-4111-8111-111111111111', role: 'OWNER', name: 'Secret Person', is_me: true },
        { user_id: '22222222-2222-4222-8222-222222222222', role: 'ADMIN', name: 'Other Person', is_me: false },
      ],
    }) as { member_count: number; roles: Record<string, number>; my_role: string | null; note?: string };
    expect(projected).toMatchObject({ member_count: 2, roles: { OWNER: 1, ADMIN: 1 }, my_role: 'OWNER' });
    expect(JSON.stringify(projected)).not.toMatch(/Secret|Other Person/i);
  });

  it('overview forModel keeps drafts/completed visible when active_campaigns is 0', () => {
    const tool = BUSINESS_TOOL_DEFINITIONS.find((entry) => entry.name === 'get_ads_overview')!;
    const projected = tool.forModel!({
      accounts: [{
        id: ACCOUNT,
        name: 'YO',
        status: 'active',
        currency: 'USD',
        my_role: 'OWNER',
        active_campaigns: 0,
        campaigns_total: 4,
        campaigns_by_status: { DRAFT: 2, COMPLETED: 2 },
        creatives_total: 2,
        ads_total: 4,
        spend_month_cents: 0,
      }],
      linkable: [],
    }) as {
      accounts: Array<{
        active_campaigns: number | null;
        campaigns_total: number | null;
        creatives_total: number | null;
        ads_total: number | null;
        campaigns_by_status: Record<string, number | null>;
      }>;
      note?: string;
    };

    expect(projected.accounts[0]).toMatchObject({
      active_campaigns: 0,
      campaigns_total: 4,
      creatives_total: 2,
      ads_total: 4,
      campaigns_by_status: { DRAFT: 2, COMPLETED: 2 },
    });
    expect(projected.note).toMatch(/active_campaigns is only status ACTIVE/i);
  });

  it('list tools project the same names the Ads UI shows', () => {
    const campaigns = BUSINESS_TOOL_DEFINITIONS.find((entry) => entry.name === 'list_ads_campaigns')!;
    const creatives = BUSINESS_TOOL_DEFINITIONS.find((entry) => entry.name === 'list_ads_creatives')!;
    const ads = BUSINESS_TOOL_DEFINITIONS.find((entry) => entry.name === 'list_ads')!;

    const camp = campaigns.forModel!({
      items: [
        { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'GTV', status: 'DRAFT', objective: 'PROFILE_VISITS', budget_cents: 5000, version: 1 },
        { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Untitled campaign', status: 'COMPLETED', objective: 'PROFILE_VISITS', budget_cents: 1000, version: 1 },
        { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Untitled campaign', status: 'DRAFT', objective: null, budget_cents: 1000, version: 1 },
        { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'Campanha de teste (aprovada para QA)', status: 'COMPLETED', objective: 'REACH', budget_cents: 2000, version: 1 },
      ],
    }) as { campaigns: Array<{ name: string | null; status: string | null }> };

    const cre = creatives.forModel!([
      { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', name: 'Emigraçao', headline: 'VIDA NA EUROPA', cta: 'VIEW_PROFILE', review_status: 'APPROVED', format: 'IMAGE' },
      { id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', name: 'IMS', headline: 'bEST', cta: 'APPLY_NOW', review_status: 'APPROVED', format: 'IMAGE' },
    ]) as { creatives: Array<{ name: string | null; review_status: string | null }> };

    const units = ads.forModel!([
      {
        id: '11111111-1111-4111-8111-111111111111',
        status: 'ACTIVE',
        campaign: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'GTV', status: 'DRAFT' },
        creative: { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', name: 'Emigraçao', headline: 'VIDA NA EUROPA', cta: 'VIEW_PROFILE', review_status: 'APPROVED', format: 'IMAGE' },
      },
    ]) as { ads: Array<{ creative_name: string | null; campaign_name: string | null }> };

    expect(camp.campaigns.map((row) => row.name)).toEqual([
      'GTV', 'Untitled campaign', 'Untitled campaign', 'Campanha de teste (aprovada para QA)',
    ]);
    expect(camp.campaigns.filter((row) => row.status === 'DRAFT')).toHaveLength(2);
    expect(cre.creatives.map((row) => `${row.name}:${row.review_status}`)).toEqual([
      'Emigraçao:APPROVED', 'IMS:APPROVED',
    ]);
    expect(units.ads[0]).toMatchObject({ creative_name: 'Emigraçao', campaign_name: 'GTV' });
  });
});
