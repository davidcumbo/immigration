// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  mutedPanfiloContexts,
  mutePanfiloContexts,
  PANFILO_MUTE_MS,
  readPanfiloCards,
  readPanfiloMutes,
  recordPanfiloCard,
  type PanfiloCardRecord,
} from './panfiloMemory';

const NOW = Date.parse('2026-10-05T12:00:00Z');
const record = (answer: string, overrides: Partial<PanfiloCardRecord> = {}): PanfiloCardRecord => ({
  surface: 'PANFILO:discovery', answer, ordinal: 4, unit: 'unit-1', partner: 'partner-1', day: '2026-10-05', ...overrides,
});

beforeEach(() => localStorage.clear());

describe('Panfilo cards shown', () => {
  it('remembers a card once per answer, per reader', () => {
    recordPanfiloCard('reader-1', record('4:a'));
    recordPanfiloCard('reader-1', record('4:a', { unit: 'unit-2' }));
    recordPanfiloCard('reader-1', record('4:a', { surface: 'PANFILO:prep' }));
    expect(readPanfiloCards('reader-1').map((card) => [card.surface, card.unit])).toEqual([
      ['PANFILO:discovery', 'unit-1'],
      ['PANFILO:prep', 'unit-1'],
    ]);
    expect(readPanfiloCards('reader-2')).toEqual([]);
    expect(readPanfiloCards(null)).toEqual([]);
  });

  it('keeps a bounded list, newest last', () => {
    for (let i = 0; i < 70; i++) recordPanfiloCard('reader-1', record(`${i}:a`, { ordinal: i }));
    const cards = readPanfiloCards('reader-1');
    expect(cards).toHaveLength(60);
    expect(cards[cards.length - 1].answer).toBe('69:a');
  });

  it('drops anything tampered with rather than trusting it', () => {
    localStorage.setItem('imm_cache:reader-1:ads-panfilo-cards', JSON.stringify({ v: [{ surface: 1 }, record('4:a')], exp: NOW * 2 }));
    expect(readPanfiloCards('reader-1')).toEqual([record('4:a')]);
  });
});

describe('"Not relevant"', () => {
  it('mutes the topics for thirty days', () => {
    mutePanfiloContexts('reader-1', 'unit-1', ['FLIGHTS', 'FLIGHTS'], NOW);
    expect(readPanfiloMutes('reader-1', NOW)).toEqual([{ unit: 'unit-1', contexts: ['FLIGHTS'], until: NOW + PANFILO_MUTE_MS }]);
    expect(readPanfiloMutes('reader-1', NOW + PANFILO_MUTE_MS)).toEqual([]);
  });

  it('holds a topic only while its ad stays hidden — "Undo" brings both back', () => {
    mutePanfiloContexts('reader-1', 'unit-1', ['FLIGHTS'], NOW);
    mutePanfiloContexts('reader-1', 'unit-2', ['ACCOMMODATION'], NOW);
    const mutes = readPanfiloMutes('reader-1', NOW);
    expect([...mutedPanfiloContexts(mutes, ['unit-1', 'unit-2'])]).toEqual(['FLIGHTS', 'ACCOMMODATION']);
    expect([...mutedPanfiloContexts(mutes, ['unit-2'])]).toEqual(['ACCOMMODATION']);
  });

  it('ignores a "not relevant" with no topic to mute', () => {
    mutePanfiloContexts('reader-1', 'unit-1', [], NOW);
    expect(readPanfiloMutes('reader-1', NOW)).toEqual([]);
  });
});
