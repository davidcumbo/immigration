import { describe, expect, it } from 'vitest';
import { PANFILO_START_MAX_LENGTH, panfiloStartState, readPanfiloStart } from './panfiloLaunch';
import { readSource } from '../test/readSource';

describe('the first words that take the member from the Home to Panfilo.ai\'s chat', () => {
  it('travel as navigation state, trimmed, and are read back once as plain text', () => {
    const state = panfiloStartState('  Quero emigrar para Portugal  ');
    expect(state).toEqual({ panfiloStart: 'Quero emigrar para Portugal' });
    expect(readPanfiloStart(state)).toBe('Quero emigrar para Portugal');
  });

  it('are bounded, and anything that is not a non-empty string is ignored', () => {
    expect(panfiloStartState('x'.repeat(PANFILO_START_MAX_LENGTH + 500)).panfiloStart).toHaveLength(PANFILO_START_MAX_LENGTH);
    expect(readPanfiloStart({ panfiloStart: 'y'.repeat(PANFILO_START_MAX_LENGTH + 5) })).toHaveLength(PANFILO_START_MAX_LENGTH);
    for (const bad of [null, undefined, 'text', 5, {}, { panfiloStart: 3 }, { panfiloStart: '   ' }, { panfiloStart: { a: 1 } }]) {
      expect(readPanfiloStart(bad)).toBeNull();
    }
  });
});

describe('the Painel de Viagem receives them', () => {
  const page = readSource('src/pages/MyJourneyPage.tsx');

  it('waits for the page and the chat\'s history, puts a member with no plan on the "no idea" path, opens the chat full screen and sends once', () => {
    expect(page).toContain('const message = readPanfiloStart(location.state);');
    expect(page).toContain('if (!message || loading || !profile || !user?.id || !discoveryHistoryReady) return;');
    expect(page).toContain("void handleUpdateProfile({ planning_stage: 'exploring' });");
    expect(page).toContain("navigate(`${location.pathname}${location.search}`, { replace: true, state: null });");
    expect(page).toContain('setIsDiscoveryExpanded(true);');
    expect(page).toContain('openAssistant(discoveryTurn.loadFailed ? undefined : message);');
    expect(page).toContain('setDiscoveryHistoryReady(true);');
  });
});
