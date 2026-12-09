import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('Settings › account group opens the Professional Profile', () => {
  const page = readSource('src/pages/SettingsPage.tsx');

  it('lists Perfil Profissional under the account group and navigates to /jobs/profile', () => {
    expect(page).toContain("id: 'talent-profile'");
    expect(page).toContain("label: t('tpTitle')");
    expect(page).toContain("desc: t('settingsTalentProfileDesc')");
    expect(page).toContain("navigate('/jobs/profile')");
    expect(page).toContain('IdCard');
  });
});
