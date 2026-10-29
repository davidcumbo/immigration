import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/** The member's CV has no print / PDF button, and no hidden print copy to render (the owner, 2026-10-29). */
describe('the member CV pages', () => {
  it.each(['src/pages/TalentProfileViewPage.tsx', 'src/pages/TalentProfilePage.tsx'])('%s has no print button nor print copy', (file) => {
    const source = readSource(file);
    expect(source).not.toContain('window.print()');
    expect(source).not.toContain('PrintCopy');
    expect(source).not.toContain('tpPrint');
  });
});
