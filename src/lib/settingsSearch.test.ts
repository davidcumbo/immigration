import { describe, expect, it } from 'vitest';
import { foldSettingsQuery, settingsRowMatches } from './settingsSearch';

describe('settingsSearch', () => {
  it('folds accents and case', () => {
    expect(foldSettingsQuery('  DefinIções  ')).toBe('definicoes');
  });

  it('matches every token against label and description', () => {
    expect(settingsRowMatches('', 'Conta')).toBe(true);
    expect(settingsRowMatches('notif', 'Notificações', 'Avisos da app')).toBe(true);
    expect(settingsRowMatches('carteira digital', 'A tua carteira digital', 'Saldo')).toBe(true);
    expect(settingsRowMatches('xyz', 'Notificações')).toBe(false);
  });
});
