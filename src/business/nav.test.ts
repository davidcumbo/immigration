import { describe, expect, it } from 'vitest';
import { BUSINESS_NAV } from './nav';

describe('BUSINESS_NAV', () => {
  it('exposes Plano while business.plans.enabled is on (the plans page was unreachable from the shell)', () => {
    const plan = BUSINESS_NAV.find((item) => item.to === '/plan');
    expect(plan).toMatchObject({
      label: 'nav.plan',
      section: 'primary',
      flag: 'business.plans.enabled',
    });
  });

  it('keeps every primary destination unique', () => {
    const tos = BUSINESS_NAV.map((item) => item.to);
    expect(new Set(tos).size).toBe(tos.length);
  });

  it('exposes Advocacia under the same Panfilo gate (not a separate Agent)', () => {
    const advocacia = BUSINESS_NAV.find((item) => item.to === '/advocacia');
    expect(advocacia).toMatchObject({
      label: 'nav.advocacia',
      section: 'products',
      permission: 'panfilo.use',
      flag: 'business.panfilo.enabled',
    });
    expect(BUSINESS_NAV.some((item) => item.to === '/panfilo')).toBe(false);
  });
});
