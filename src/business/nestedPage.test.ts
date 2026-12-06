import { describe, expect, it } from 'vitest';
import {
  hidesBusinessShellRail,
  hidesBusinessShellTopbar,
  isBusinessImmersivePage,
  isBusinessOverviewPath,
} from './nestedPage';

describe('Business shell chrome', () => {
  it('keeps the visão-geral topbar only on Overview', () => {
    expect(isBusinessOverviewPath('/')).toBe(true);
    expect(hidesBusinessShellTopbar('/')).toBe(false);
    expect(hidesBusinessShellTopbar('/conexoes')).toBe(true);
    expect(hidesBusinessShellTopbar('/jobs')).toBe(true);
    expect(hidesBusinessShellTopbar('/advocacia/panfilo')).toBe(true);
    expect(hidesBusinessShellTopbar('/members')).toBe(true);
    expect(hidesBusinessShellTopbar('/market')).toBe(true);
    expect(hidesBusinessShellTopbar('/formacao')).toBe(true);
  });

  it('hides topbar and rail on immersive object pages', () => {
    expect(isBusinessImmersivePage('/conexoes/casos/abc-123')).toBe(true);
    expect(isBusinessImmersivePage('/jobs/abc')).toBe(true);
    expect(isBusinessImmersivePage('/jobs/abc/edit')).toBe(true);
    expect(isBusinessImmersivePage('/jobs/new')).toBe(true);
    expect(isBusinessImmersivePage('/jobs/applications/x')).toBe(true);
    expect(isBusinessImmersivePage('/talents/u1')).toBe(true);
    expect(isBusinessImmersivePage('/market/listing-1')).toBe(true);
    expect(isBusinessImmersivePage('/market/orders/o1')).toBe(true);
    expect(isBusinessImmersivePage('/partners/offers/o1')).toBe(true);
    expect(isBusinessImmersivePage('/admin/verifications/v1')).toBe(true);
    expect(hidesBusinessShellTopbar('/conexoes/casos/abc-123')).toBe(true);
    expect(hidesBusinessShellRail('/conexoes/casos/abc-123')).toBe(true);
  });

  it('keeps the rail on product lists (page header only, no visão-geral bar)', () => {
    expect(isBusinessImmersivePage('/conexoes')).toBe(false);
    expect(isBusinessImmersivePage('/jobs')).toBe(false);
    expect(isBusinessImmersivePage('/advocacia/panfilo')).toBe(false);
    expect(isBusinessImmersivePage('/market')).toBe(false);
    expect(isBusinessImmersivePage('/market/orders')).toBe(false);
    expect(isBusinessImmersivePage('/members')).toBe(false);
    expect(hidesBusinessShellRail('/conexoes')).toBe(false);
    expect(hidesBusinessShellRail('/jobs')).toBe(false);
    expect(hidesBusinessShellRail('/')).toBe(false);
  });
});
