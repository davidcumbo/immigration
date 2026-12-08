import { describe, it, expect } from 'vitest';
import { cn, formatRelativeTime, getExternalVideoId, getExternalVideoEmbedUrl, extractExternalVideoUrl } from './utils';

describe('cn', () => {
  it('joins class names', () => {
    expect(cn('a', 'b')).toBe('a b');
  });
  it('drops falsy values', () => {
    expect(cn('a', false && 'b', undefined, null, 'c')).toBe('a c');
  });
  it('de-duplicates conflicting Tailwind classes (last wins)', () => {
    expect(cn('p-2', 'p-4')).toBe('p-4');
  });
});

describe('getExternalVideoId', () => {
  it('parses standard watch URLs', () => {
    expect(getExternalVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });
  it('parses youtu.be short URLs', () => {
    expect(getExternalVideoId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });
  it('parses shorts URLs', () => {
    expect(getExternalVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
  });
  it('returns null for a link that is not an external video', () => {
    expect(getExternalVideoId('https://example.com/video')).toBeNull();
    expect(getExternalVideoId('')).toBeNull();
  });
});

describe('getExternalVideoEmbedUrl', () => {
  it('builds an embed URL from a short link', () => {
    expect(getExternalVideoEmbedUrl('https://youtu.be/dQw4w9WgXcQ')).toBe(
      'https://www.youtube.com/embed/dQw4w9WgXcQ'
    );
  });
});

describe('extractExternalVideoUrl', () => {
  it('finds an external video link inside a block of text', () => {
    expect(extractExternalVideoUrl('watch this https://youtu.be/dQw4w9WgXcQ it is great')).toBe(
      'https://youtu.be/dQw4w9WgXcQ'
    );
  });
  it('returns null when there is no video link', () => {
    expect(extractExternalVideoUrl('no links here at all')).toBeNull();
  });
});

describe('formatRelativeTime', () => {
  it('uses a native Lingala pack (Kinshasa/Brazzaville digital) with digits', () => {
    const recent = new Date(Date.now() - 5_000).toISOString();
    expect(formatRelativeTime(recent, 'ln')).toBe('Sikawa');
    expect(formatRelativeTime(new Date(Date.now() - 25_000).toISOString(), 'ln')).toBe('Esali 25 s');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 60_000).toISOString(), 'ln')).toBe('Esali 3 min');
    expect(formatRelativeTime(new Date(Date.now() - 2 * 3_600_000).toISOString(), 'ln')).toBe('Esali 2 h');
    expect(formatRelativeTime(new Date(Date.now() - 1 * 86_400_000).toISOString(), 'ln')).toBe('Lobi');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 86_400_000).toISOString(), 'ln')).toBe('Esali 3 mikolo');
  });

  it('uses a native Fiote/Ibinda pack (Cabinda digital) with digits', () => {
    const recent = new Date(Date.now() - 5_000).toISOString();
    expect(formatRelativeTime(recent, 'ibinda')).toBe('Bwabu');
    expect(formatRelativeTime(new Date(Date.now() - 25_000).toISOString(), 'ibinda')).toBe('Mavingi 25 s');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 60_000).toISOString(), 'ibinda')).toBe('Mavingi 3 min');
    expect(formatRelativeTime(new Date(Date.now() - 2 * 3_600_000).toISOString(), 'ibinda')).toBe('Mavingi 2 h');
    expect(formatRelativeTime(new Date(Date.now() - 1 * 86_400_000).toISOString(), 'ibinda')).toBe('Zono');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 86_400_000).toISOString(), 'ibinda')).toBe('Mavingi 3 bilumbu');
  });

  it('uses a native Umbundu pack (Planalto digital) with digits', () => {
    const recent = new Date(Date.now() - 5_000).toISOString();
    expect(formatRelativeTime(recent, 'umb')).toBe('Cilo');
    expect(formatRelativeTime(new Date(Date.now() - 25_000).toISOString(), 'umb')).toBe('Kwapita 25 s');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 60_000).toISOString(), 'umb')).toBe('Kwapita 3 min');
    expect(formatRelativeTime(new Date(Date.now() - 2 * 3_600_000).toISOString(), 'umb')).toBe('Kwapita 2 h');
    expect(formatRelativeTime(new Date(Date.now() - 1 * 86_400_000).toISOString(), 'umb')).toBe('Hela');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 86_400_000).toISOString(), 'umb')).toBe('Kwapita 3 oloneke');
  });

  it('uses a native isiZulu pack (PanSALB digital) with digits', () => {
    const recent = new Date(Date.now() - 5_000).toISOString();
    expect(formatRelativeTime(recent, 'zu')).toBe('Khona manje');
    expect(formatRelativeTime(new Date(Date.now() - 25_000).toISOString(), 'zu')).toBe('25 s');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 60_000).toISOString(), 'zu')).toBe('3 min');
    expect(formatRelativeTime(new Date(Date.now() - 2 * 3_600_000).toISOString(), 'zu')).toBe('2 h');
    expect(formatRelativeTime(new Date(Date.now() - 1 * 86_400_000).toISOString(), 'zu')).toBe('Izolo');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 86_400_000).toISOString(), 'zu')).toBe('3 izinsuku ezedlule');
  });

  it('uses a native Amharic pack (AELC Ge\'ez / Fidel) with digits and በፊት', () => {
    const recent = new Date(Date.now() - 5_000).toISOString();
    expect(formatRelativeTime(recent, 'am')).toBe('አሁን');
    expect(formatRelativeTime(new Date(Date.now() - 25_000).toISOString(), 'am')).toBe('ከ25 ሰከንድ በፊት');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 60_000).toISOString(), 'am')).toBe('ከ3 ደቂቃ በፊት');
    expect(formatRelativeTime(new Date(Date.now() - 2 * 3_600_000).toISOString(), 'am')).toBe('ከ2 ሰዓት በፊት');
    expect(formatRelativeTime(new Date(Date.now() - 1 * 86_400_000).toISOString(), 'am')).toBe('ትላንት');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 86_400_000).toISOString(), 'am')).toBe('ከ3 ቀን በፊት');
    expect(formatRelativeTime(new Date(Date.now() - 2 * 7 * 86_400_000).toISOString(), 'am')).toBe('ከ2 ሳምንት በፊት');
    expect(formatRelativeTime(new Date(Date.now() - 6 * 365 * 86_400_000).toISOString(), 'am')).toBe('ከረጅም ጊዜ በፊት');
  });

  it('uses a native Hausa pack (NERDC Boko digital) with digits and hooked letters', () => {
    const recent = new Date(Date.now() - 5_000).toISOString();
    expect(formatRelativeTime(recent, 'ha')).toBe('Yanzu-yanzu');
    expect(formatRelativeTime(new Date(Date.now() - 25_000).toISOString(), 'ha')).toBe('25 s');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 60_000).toISOString(), 'ha')).toBe('3 min');
    expect(formatRelativeTime(new Date(Date.now() - 2 * 3_600_000).toISOString(), 'ha')).toBe('2 h');
    expect(formatRelativeTime(new Date(Date.now() - 1 * 86_400_000).toISOString(), 'ha')).toBe('Jiya');
    expect(formatRelativeTime(new Date(Date.now() - 3 * 86_400_000).toISOString(), 'ha')).toBe('kwanaki 3 da suka wuce');
  });

  it('maps other African UI languages onto the delivery catalogue', () => {
    const recent = new Date(Date.now() - 5_000).toISOString();
    expect(formatRelativeTime(recent, 'ff')).toBe("à l'instant");
  });
});
