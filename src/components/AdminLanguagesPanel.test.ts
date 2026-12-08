import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('AdminLanguagesPanel', () => {
  it('is wired into the Geral overview and reads the central registry', () => {
    const panel = readSource('src/components/AdminLanguagesPanel.tsx');
    expect(panel).toContain('LANGUAGE_REGISTRY');
    expect(panel).toContain('availability');
    const overview = readSource('src/components/AdminOverview.tsx');
    expect(overview).toContain('<AdminLanguagesPanel');
  });

  it('stays console-only', () => {
    const isolation = readSource('scripts/console-isolation.mjs');
    expect(isolation).toContain("'src/components/AdminLanguagesPanel.tsx'");
  });
});
