import { describe, expect, it } from 'vitest';
import { flagEmojiToCountryCode } from './flagEmoji';

describe('flagEmojiToCountryCode', () => {
  it('reads the country a flag emoji names — the code of its real flag image', () => {
    expect(flagEmojiToCountryCode('🇦🇴')).toBe('ao');
    expect(flagEmojiToCountryCode('🇧🇷')).toBe('br');
    expect(flagEmojiToCountryCode('🇨🇻')).toBe('cv');
    expect(flagEmojiToCountryCode('🇵🇹')).toBe('pt');
  });

  it('gives no country for a themed group\'s emoji, so it is never shown a borrowed flag', () => {
    // The four themed groups in production: 🤝 Ajuda Mútua, 🌍 CPLP, 💻 Nómadas, 📄 Vistos Europa.
    for (const themed of ['🤝', '🌍', '💻', '📄']) {
      expect(flagEmojiToCountryCode(themed), themed).toBeNull();
    }
  });

  it('gives no country for nothing, or for anything but one pair of regional letters', () => {
    expect(flagEmojiToCountryCode('')).toBeNull();
    expect(flagEmojiToCountryCode('AO')).toBeNull();
    expect(flagEmojiToCountryCode('🇦')).toBeNull();
    expect(flagEmojiToCountryCode('🇦🇴🇵🇹')).toBeNull();
  });
});
