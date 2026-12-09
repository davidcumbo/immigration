import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

describe('TalentTabs — Guardadas in the header, not in the tab row', () => {
  const tabs = readSource('src/components/talentProfile/TalentTabs.tsx');
  const profile = readSource('src/pages/TalentProfilePage.tsx');
  const jobs = readSource('src/pages/JobsPage.tsx');

  it('keeps jobs, applications and profile in the tab row — not saved', () => {
    expect(tabs).toContain("to: '/jobs'");
    expect(tabs).toContain("to: '/jobs/applications'");
    expect(tabs).toContain("to: '/jobs/profile'");
    expect(tabs).not.toMatch(/TABS\s*=\s*\[[^\]]*\/saved\/all/s);
  });

  it('exposes a header bookmark control for saved jobs', () => {
    expect(tabs).toContain('TalentSavedHeaderButton');
    expect(tabs).toContain("to={TALENT_SAVED_PATH}");
    expect(tabs).toContain('className="ui-control"');
    expect(tabs).toContain("aria-label={t('tpTabSaved')}");
  });

  it('puts that control in the PageHeader on Talent pages', () => {
    expect(profile).toContain('right={<TalentSavedHeaderButton />}');
    expect(jobs).toContain('right={<TalentSavedHeaderButton />}');
    expect(jobs).toContain('right={session ? <TalentSavedHeaderButton /> : undefined}');
  });
});
