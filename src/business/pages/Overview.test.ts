// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const business = vi.hoisted(() => ({
  flags: {} as Record<string, unknown>,
  permissions: new Set<string>(),
  answers: {} as Record<string, unknown>,
  asked: [] as Array<{ name: string; args: Record<string, unknown> | null }>,
}));

vi.mock('../BusinessContext', () => ({
  useBusiness: () => ({
    organization: { id: 'org-1' },
    bootstrap: { access: { display_name: 'Ana Silva' }, flags: business.flags },
    can: (permission: string) => business.permissions.has(permission),
  }),
  useRpc: (name: string, args: Record<string, unknown> | null) => {
    business.asked.push({ name, args });
    return { data: args ? business.answers[name] ?? null : null, error: null, loading: false, reload: () => undefined };
  },
}));
vi.mock('../Invitations', () => ({ PendingInvitations: () => null }));

import en from '../i18n/en';
import { setActiveBusinessLanguage } from '../i18n/runtime';
import { Overview } from './Overview';

const ORGANIZATION = {
  id: 'org-1', name: 'EDX Immigration', legal_name: 'EDX Lda', org_type: 'IMMIGRATION_AGENCY', industry: null, size_band: null,
  country_code: 'PT', city: 'Lisboa', website_url: null, description: null, logo_url: null, cover_url: null, status: 'active',
  verification_status: 'UNVERIFIED', created_at: '2026-10-05T10:00:00Z', role: 'OWNER', tax_id: { country_code: 'PT', masked: null },
  member_count: 3, page: null, latest_verification: null,
};
const MARKET = {
  verified: true, listings: { active: 4 }, orders: { paid: 2, processing: 1, shipped: 1, delivered: 9 },
  revenue: { total: 120, last_30_days: 40, orders_30_days: 5, units_30_days: 6 }, to_fulfil: 3, low_stock: [],
  top_products: [{ id: 'p1', name: 'Travel bag', sales_count: 9, image: null }],
};
const TALENT = { jobs: { OPEN: 2 }, applications: {}, upcoming_interviews: [] };
const PARTNERS = { verified: true, profile: { status: 'APPROVED' }, offers: { total: 2, live: 1, pending: 1 } };

let host: HTMLDivElement;
let root: Root;

function renderOverview(): HTMLDivElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(createElement(MemoryRouter, null, createElement(Overview))));
  return host;
}

const askedWith = (name: string) => business.asked.filter((call) => call.name === name).map((call) => call.args);

beforeAll(() => setActiveBusinessLanguage('en', en));
beforeEach(() => {
  business.flags = { 'business.market.enabled': true, 'business.talent.enabled': true, 'business.partners.enabled': true, 'business.adsIntegration.enabled': false };
  business.permissions = new Set(['market.read', 'partners.read', 'audit.read', 'members.manage', 'verification.manage', 'org.manage']);
  business.answers = {
    business_get_organization: ORGANIZATION, business_market_summary: MARKET, business_talent_summary: TALENT,
    business_partner_overview: PARTNERS, business_list_audit: [],
  };
  business.asked = [];
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the organization dashboard', () => {
  it('never asks for a product that is off, or that this member may not read', () => {
    renderOverview();
    // Talent is on but this member has no talent.read; Ads is off.
    expect(askedWith('business_talent_summary').every((args) => args === null)).toBe(true);
    expect(askedWith('business_ads_overview').every((args) => args === null)).toBe(true);
    expect(askedWith('business_market_summary')).toContainEqual({ p_org_id: 'org-1' });
    expect(askedWith('business_partner_overview')).toContainEqual({ p_org_id: 'org-1' });
    expect(askedWith('business_list_audit')).toContainEqual({ p_org_id: 'org-1', p_before: null, p_limit: 6 });
  });

  it('greets the member by first name and puts what needs someone in the one orange card', () => {
    const view = renderOverview();
    expect(view.querySelector('h1')?.textContent).toMatch(/^Good (morning|afternoon|evening), Ana$/);
    const figures = [...view.querySelectorAll('.dash-cluster > .dash-card')];
    expect(figures.map((card) => card.querySelector('h2')?.textContent)).toEqual(['To ship', 'Revenue (30 days)', 'Live offers', 'Verification']);
    expect(figures.map((card) => card.classList.contains('dash-card--accent'))).toEqual([true, false, false, false]);
  });

  it('charts the orders when no application has moved, the tallest bar in orange', () => {
    const view = renderOverview();
    const chart = view.querySelector('ol[aria-label="Orders by status"]');
    expect(chart).not.toBeNull();
    expect(chart?.querySelector('.dash-bar--hot .dash-bar-label')?.textContent).toBe('Delivered');
  });

  it('shows the next steps while some are left, with the share done', () => {
    const view = renderOverview();
    const titles = [...view.querySelectorAll('.dash-card h2')].map((title) => title.textContent);
    expect(titles).toContain('Next steps');
    // Three members: inviting is done; verifying and linking the page are not.
    expect(view.querySelector('.dash-ring')?.getAttribute('aria-label')).toBe('1 of 3 done');
  });

  it('neither asks for nor shows the activity without audit.read', () => {
    business.permissions.delete('audit.read');
    const view = renderOverview();
    expect(askedWith('business_list_audit').every((args) => args === null)).toBe(true);
    expect([...view.querySelectorAll('.dash-card h2')].map((title) => title.textContent)).not.toContain('Activity');
  });
});
