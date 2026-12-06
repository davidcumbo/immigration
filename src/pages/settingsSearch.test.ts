import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const page = readFileSync(path.join(process.cwd(), 'src/pages/SettingsPage.tsx'), 'utf8');

describe('Settings list search', () => {
  it('exposes the platform lupa on the main settings list', () => {
    expect(page).toContain('search={{');
    expect(page).toContain('showSearch');
    expect(page).toContain("t('searchSettings')");
    expect(page).toContain('settingsRowMatches');
    expect(page).toContain('UiEmptyState');
    expect(page).toContain("t('settingsSearchEmpty')");
  });

  it('keeps search only on the list header (not on inner ?section= screens)', () => {
    const listHeader = page.slice(
      page.indexOf('backTo="/"'),
      page.indexOf('{meta?.hero &&'),
    );
    expect(listHeader).toContain('search={{');
    expect(page).toContain("onBack={() => screenBack(() => openView(null))}");
  });
});
