import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Cards must keep buttons and letters inside their box (owner, 2026-11-10). The rules live in the
 * product stylesheets; this test pins the invariants so a later edit cannot drop them.
 */
const root = resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');

describe('card containment', () => {
  it('keeps ui-card pills and titles from escaping the card', () => {
    const css = read('components/ui/surface.css');
    expect(css).toMatch(/\.ui-card\s*\{[^}]*overflow:\s*hidden/s);
    expect(css).toMatch(/\.ui-card\s*\{[^}]*min-width:\s*0/s);
    expect(css).toMatch(/\.ui-card\s*\.ui-pill[\s\S]*?max-width:\s*100%/);
    expect(css).toMatch(/\.ui-card\s*\.ui-pill[\s\S]*?white-space:\s*normal/);
    expect(css).toMatch(/\.ui-card[^{]*:where\([\s\S]*?\.ui-list-title[\s\S]*?\)[\s\S]*?overflow-wrap:\s*anywhere/);
    expect(css).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*max-content\)/);
  });

  it('forces list-row icon pills to a fixed circle on a phone (no tall wrapped labels)', () => {
    const css = read('components/ui/surface.css');
    // Even with keep-label, a squeezed row action ("Entrar no Grupo") must not wrap tall.
    expect(css).toMatch(/\.ui-list-row\s+\.ui-pill:has\(>\s*svg\)\s*\{[^}]*width:\s*38px;[^}]*height:\s*38px;[^}]*font-size:\s*0;/s);
    expect(css).toMatch(/\.ui-list-row\s+\.ui-pill:has\(>\s*svg\)\s+\.ui-pill-label\s*\{\s*display:\s*none;/);
  });

  it('keeps Business and Ads buttons inside their cards', () => {
    for (const [file, card, btn] of [
      ['business/business.css', 'biz-card', 'biz-btn'],
      ['ads/ads.css', 'ads-card', 'ads-btn'],
    ] as const) {
      const css = read(file);
      expect(css, file).toMatch(new RegExp(`\\.${card}\\s*\\{[^}]*overflow:\\s*hidden`, 's'));
      expect(css, file).toMatch(new RegExp(`\\.${card}\\s*:is\\(\\.${btn}`));
      expect(css, file).toMatch(new RegExp(`\\.${card}[\\s\\S]*?white-space:\\s*normal`));
      expect(css, file).toMatch(new RegExp(`\\.${card}[\\s\\S]*?overflow-wrap:\\s*anywhere`));
      // Icon+label anywhere → icon-only circle on a phone (card or PageHeader).
      expect(css, file).toMatch(
        new RegExp(
          `:is\\(\\.${btn}[^)]*\\):has\\(>\\s*svg\\):not\\(\\.${btn}--keep-label\\)\\s*\\{[^}]*width:\\s*2\\.375rem;[^}]*font-size:\\s*0;`,
          's',
        ),
      );
    }
  });
});
