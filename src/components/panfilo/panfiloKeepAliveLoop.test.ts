import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';

/**
 * Opening Panfilo.ai mounts PanfiloJourneyKeepAlive. If its effects depend on the
 * whole `discoveryTurn` object, every setView/load recreates that object and the
 * effect re-fires → Maximum update depth → root ErrorBoundary ("Algo correu mal.").
 */
describe('PanfiloJourneyKeepAlive does not loop on open', () => {
  const keepAlive = readSource('src/components/panfilo/PanfiloJourneyKeepAlive.tsx');
  const turnHook = readSource('src/hooks/useAssistantTurn.ts');

  it('loads the conversation from stable load + userId only', () => {
    expect(keepAlive).toMatch(/void load\(\)\.finally\(/);
    expect(keepAlive).toMatch(/\}, \[userId, load\]\);/);
    expect(keepAlive).not.toMatch(/\}, \[userId, discoveryTurn\]\);/);
  });

  it('publishes the facade from stable fields, not the whole discoveryTurn object', () => {
    expect(keepAlive).toContain('setJourneyPanfiloTurnFacade({');
    expect(keepAlive).not.toMatch(/\}, \[discoveryTurn\]\);/);
  });

  it('clears the facade only on unmount — never between field updates (IDLE send would drop CV auto-send)', () => {
    expect(keepAlive).toMatch(/return \(\) => setJourneyPanfiloTurnFacade\(null\);\s*\}, \[\]\);/);
    expect(keepAlive).toContain('setJourneyPanfiloTurnFacade({');
  });

  it('skips setView notify when the patched fields did not change', () => {
    expect(turnHook).toContain('if (!changed) return;');
  });

  it('memoizes the useAssistantTurn return so identity is stable for the same view', () => {
    expect(turnHook).toMatch(/return useMemo\(/);
  });

  it('drains pendingLaunchMessage with the live send and never clears on failure', () => {
    expect(keepAlive).toContain('clearPanfiloLaunchMessage');
    expect(keepAlive).toContain('pendingLaunchMessage');
    expect(keepAlive).toContain('if (!turnReady || !userId || !launchText || sending) return;');
    expect(keepAlive).toContain('jobId: launchJobId');
    expect(keepAlive).toContain('conversation: [...discoveryMessages, question]');
    expect(keepAlive).toContain('clearPanfiloLaunchMessage();');
    // Idempotent: words already in the thread only clear the queue.
    expect(keepAlive).toContain('m.role === \'user\' && m.content === launchText');
  });
});
