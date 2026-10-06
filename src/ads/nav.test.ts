import { describe, expect, it } from 'vitest';
import { ADS_NAV, navVisible } from './nav';

// A team member only sees the sections their role can open (owner's rule).
const visible = (role: string, isStaff = false) =>
  ADS_NAV.filter(item => navVisible(item, role, isStaff)).map(item => item.to);

describe('Ads Manager navigation by role', () => {
  it('shows the billing manager only the overview, billing, settings and help', () => {
    const paths = visible('BILLING_MANAGER');
    expect(paths).toContain('/billing');
    for (const hidden of ['/campaigns', '/ad-sets', '/ads', '/creatives', '/audiences', '/reports', '/team', '/verification']) {
      expect(paths).not.toContain(hidden);
    }
  });
  it('shows the creative manager the campaign work but not billing or the team', () => {
    const paths = visible('CREATIVE_MANAGER');
    expect(paths).toContain('/creatives');
    expect(paths).toContain('/campaigns');
    expect(paths).not.toContain('/billing');
    expect(paths).not.toContain('/team');
  });
  it('shows the owner every section except the staff console', () => {
    const paths = visible('OWNER');
    expect(paths).toEqual(ADS_NAV.filter(item => item.section !== 'staff').map(item => item.to));
  });
  it('shows the staff console to staff only, whatever their role', () => {
    const staff = ADS_NAV.filter(item => item.section === 'staff');
    expect(staff.length).toBeGreaterThan(0);
    for (const item of staff) {
      expect(navVisible(item, 'OWNER', false)).toBe(false);
      expect(navVisible(item, 'ANALYST', true)).toBe(true);
    }
  });
  it('hides every guarded section from an unknown role', () => {
    expect(ADS_NAV.filter(item => item.needs && navVisible(item, 'SOMETHING_ELSE', false))).toEqual([]);
  });
});
