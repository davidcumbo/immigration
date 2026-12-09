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
    expect(keepAlive).toMatch(/void load\(\);/);
    expect(keepAlive).toMatch(/\}, \[userId, load\]\);/);
    expect(keepAlive).not.toMatch(/\}, \[userId, discoveryTurn\]\);/);
  });

  it('publishes the facade from stable fields, not the whole discoveryTurn object', () => {
    expect(keepAlive).toContain('setJourneyPanfiloTurnFacade({');
    expect(keepAlive).not.toMatch(/\}, \[discoveryTurn\]\);/);
  });

  it('clears the facade only on unmount — never between field updates (IDLE send would drop CV auto-send)', () => {
    expect(keepAlive).toMatch(/return \(\) => setJourneyPanfiloTurnFacade\(null\);\s*\}, \[\]\);/);
    // The publish effect must not null the facade in its own cleanup.
    const publish = keepAlive.split('setJourneyPanfiloTurnFacade({')[1] ?? '';
    const publishEffect = publish.slice(0, publish.indexOf('}, ['));
    expect(publishEffect).not.toContain('setJourneyPanfiloTurnFacade(null)');
  });

  it('skips setView notify when the patched fields did not change', () => {
    expect(turnHook).toContain('if (!changed) return;');
  });

  it('memoizes the useAssistantTurn return so identity is stable for the same view', () => {
    expect(turnHook).toMatch(/return useMemo\(/);
  });
});
