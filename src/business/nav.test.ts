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

  it('exposes Advocacia and Panfilo.ai under the same Agent gate', () => {
    const advocacia = BUSINESS_NAV.find((item) => item.to === '/advocacia');
    const panfilo = BUSINESS_NAV.find((item) => item.to === '/advocacia/panfilo');
    expect(advocacia).toMatchObject({
      label: 'nav.advocacia',
      section: 'products',
      permission: 'panfilo.use',
      flag: 'business.panfilo.enabled',
    });
    expect(panfilo).toMatchObject({
      label: 'nav.panfilo',
      section: 'products',
      permission: 'panfilo.use',
      flag: 'business.panfilo.enabled',
    });
    expect(BUSINESS_NAV.some((item) => item.to === '/panfilo')).toBe(false);
  });

  it('exposes Conexões for relocation or talent (outside Advocacia)', () => {
    const conexoes = BUSINESS_NAV.find((item) => item.to === '/conexoes');
    expect(conexoes).toMatchObject({
      label: 'nav.conexoes',
      section: 'products',
      anyOf: ['relocation.read', 'talent.read'],
    });
    expect(conexoes?.permission).toBeUndefined();
    expect(BUSINESS_NAV.some((item) => item.to === '/relocation')).toBe(false);
    expect(BUSINESS_NAV.some((item) => item.to === '/advocacia/casos')).toBe(false);
  });
});
