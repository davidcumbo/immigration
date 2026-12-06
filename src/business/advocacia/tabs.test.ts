import { describe, expect, it } from 'vitest';
import { ADVOCACIA_TABS } from './tabs';

describe('ADVOCACIA_TABS', () => {
  it('keeps practice tools only — person links live under Conexões', () => {
    expect(ADVOCACIA_TABS.map((tab) => tab.id)).toEqual([
      'panfilo',
      'sala',
      'passaporte',
      'formularios',
      'clientes',
    ]);
    expect(ADVOCACIA_TABS.some((tab) => tab.id === 'casos' || tab.to.includes('casos'))).toBe(false);
    expect(ADVOCACIA_TABS.every((tab) => tab.to.startsWith('/advocacia/'))).toBe(true);
  });
});
