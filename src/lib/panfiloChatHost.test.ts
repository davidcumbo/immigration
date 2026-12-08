import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('minimised Panfilo.ai matches the mentoring floating window pattern', () => {
  it('reuses CallMini geometry and expands back to /my-journey', () => {
    const mini = readSource('src/components/panfilo/PanfiloMini.tsx');
    expect(mini).toContain("from '../mentoring/call/CallMini'");
    const host = readSource('src/components/panfilo/ActivePanfiloHost.tsx');
    expect(host).toContain('expandPanfiloJourneyChat');
    expect(host).toContain("'/my-journey'");
    expect(host).toContain('minimizePanfiloJourneyChat');
  });

  it('inherits CallMini phone vs desktop sizes for responsive minimise', () => {
    const callMini = readSource('src/components/mentoring/call/CallMini.tsx');
    expect(callMini).toContain('const PHONE = { width: 112, height: 160 }');
    expect(callMini).toContain('const DESKTOP = { width: 176, height: 248 }');
    expect(callMini).toContain('STORY_DESKTOP_BREAKPOINT');
    expect(readSource('src/components/panfilo/PanfiloMini.tsx')).toContain('<CallMini');
  });


  it('sign-out clears the chat like lib/activeCall.ts', () => {
    const auth = readSource('src/lib/AuthContext.tsx');
    expect(auth).toContain("import { clearActivePanfiloChat } from './activePanfiloChat';");
    expect(auth).toMatch(/clearActiveCall\(\);[\s\S]*clearActivePanfiloChat\(\);/);
  });

  it('MyJourneyPage opens expanded and minimises away from the route', () => {
    const page = readSource('src/pages/MyJourneyPage.tsx');
    expect(page).toContain('openPanfiloJourneyChat');
    expect(page).toContain('minimizePanfiloJourneyChat');
    expect(page).toContain('panfiloJourneyShowsStage(location.pathname)');
    expect(page).toContain('useJourneyPanfiloTurn');
    expect(page).not.toContain('useAssistantTurn({');
  });
});

describe('interview prep Panfilo chat opens expanded by default', () => {
  it('starts with isExpanded true', () => {
    expect(readSource('src/components/journey/JourneyPrepTab.tsx')).toContain('const [isExpanded, setIsExpanded] = useState(true);');
  });
});