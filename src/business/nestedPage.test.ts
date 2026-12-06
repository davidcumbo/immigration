import { describe, expect, it } from 'vitest';
import { isBusinessNestedPage } from './nestedPage';

describe('isBusinessNestedPage', () => {
  it('hides shell chrome on case detail and other object pages', () => {
    expect(isBusinessNestedPage('/conexoes/casos/abc-123')).toBe(true);
    expect(isBusinessNestedPage('/advocacia/casos/abc-123')).toBe(true);
    expect(isBusinessNestedPage('/jobs/abc')).toBe(true);
    expect(isBusinessNestedPage('/jobs/abc/edit')).toBe(true);
    expect(isBusinessNestedPage('/jobs/new')).toBe(true);
    expect(isBusinessNestedPage('/jobs/applications/x')).toBe(true);
    expect(isBusinessNestedPage('/talents/u1')).toBe(true);
    expect(isBusinessNestedPage('/market/listing-1')).toBe(true);
    expect(isBusinessNestedPage('/market/listing-1/edit')).toBe(true);
    expect(isBusinessNestedPage('/market/orders/o1')).toBe(true);
    expect(isBusinessNestedPage('/partners/offers/o1')).toBe(true);
    expect(isBusinessNestedPage('/admin/verifications/v1')).toBe(true);
  });

  it('keeps shell chrome on lists and hub tabs', () => {
    expect(isBusinessNestedPage('/')).toBe(false);
    expect(isBusinessNestedPage('/conexoes')).toBe(false);
    expect(isBusinessNestedPage('/advocacia/casos')).toBe(false);
    expect(isBusinessNestedPage('/advocacia/panfilo')).toBe(false);
    expect(isBusinessNestedPage('/jobs')).toBe(false);
    expect(isBusinessNestedPage('/market')).toBe(false);
    expect(isBusinessNestedPage('/market/orders')).toBe(false);
    expect(isBusinessNestedPage('/members')).toBe(false);
  });
});
