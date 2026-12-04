import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/** The search page's field (the owner, 2026-10-29 + 2026-12-04): filled pill, submit lupa while typing. */
describe('the search page field', () => {
  const page = readSource('src/pages/SearchPage.tsx');
  const field = readSource('src/components/ui/PageFilters.tsx');

  it('is one filled field with a clickable lupa once the user has typed — no filter card, no worded Pesquisar chip', () => {
    expect(page).toContain('variant="filled"');
    expect(page).not.toContain('<PageFilterBar');
    expect(page).toContain('enterKeyHint="search"');
    expect(page).toContain('onSubmit={');
    expect(page).toContain('submitLabel={t(\'search\')}');
    expect(page.match(/<SearchField/g)).toHaveLength(1);
    expect(page).not.toMatch(/>\s*Pesquisar\s*</);
  });

  it('lives in the header bar, beside the back circle, with no explanatory line', () => {
    expect(page).toContain('<header className="ui-bar search-bar">');
    expect(page).toContain('<h1 className="sr-only">{t(\'search\')}</h1>');
    expect(page).not.toContain("t('searchEverythingDesc')");
    expect(page).not.toContain('<PageHeader');
  });

  it('draws no outline in any state, and the other filter bars keep theirs', () => {
    expect(field).toContain("filled && 'ui-search-filled h-[38px] rounded-full border-0 hover:border-0 focus:border-0 focus:ring-0'");
    expect(field).toContain("variant = 'outlined'");
    expect(field).toContain('canSubmit');
    expect(readSource('src/index.css')).toContain('#root input.ui-search-filled {');
    expect(readSource('src/components/ui/surface.css')).toContain('body .ui-page input.ui-search-filled:focus-visible');
  });
});
