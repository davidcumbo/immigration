import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

describe('minimised Panfilo.ai matches the mentoring floating window pattern', () => {
  it('reuses CallMini for the avatar; Maximize opens /my-journey full screen', () => {
    const mini = readSource('src/components/panfilo/PanfiloMini.tsx');
    expect(mini).toContain("from '../mentoring/call/CallMini'");
    expect(mini).toContain('onOpenFull');
    expect(mini).toContain('setCardOpen(true)');
    expect(mini).toContain('panfilo-mini-card');
    expect(mini).toContain('lastAssistant');
    expect(mini).toContain('sendReply');
    expect(mini).toContain('persistJourneyDiscoveryMessage');
    expect(mini).toContain('feedOrganizeJourneyPlaceholder');
    expect(mini).toContain('ArrowUp');
    expect(mini).toContain('panfilo-mini-card__scrim');
    const host = readSource('src/components/panfilo/ActivePanfiloHost.tsx');
    expect(host).toContain('expandPanfiloJourneyChat');
    expect(host).toContain("'/my-journey'");
    expect(host).toContain('minimizePanfiloJourneyChat');
    expect(host).toContain('onOpenFull={openFull}');
  });

  it('inherits CallMini phone vs desktop sizes for the collapsed avatar', () => {
    const callMini = readSource('src/components/mentoring/call/CallMini.tsx');
    expect(callMini).toContain('const PHONE = { width: 112, height: 160 }');
    expect(callMini).toContain('const DESKTOP = { width: 176, height: 248 }');
    expect(callMini).toContain('STORY_DESKTOP_BREAKPOINT');
    expect(readSource('src/components/panfilo/PanfiloMini.tsx')).toContain('<CallMini');
    const css = readSource('src/components/panfilo/panfiloMini.css');
    expect(css).toContain('.panfilo-mini-card');
    expect(css).toContain('backdrop-filter');
    expect(css).toContain('blur(28px');
    expect(css).toMatch(/rgba\(18,\s*18,\s*20,\s*0\.42\)/);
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

  it('hides the site Navbar and BottomNav while the Painel Panfilo stage fills the phone', () => {
    const app = readSource('src/App.tsx');
    expect(app).toContain('isJourneyPanfiloStage');
    expect(app).toContain('panfiloJourneyShowsStage(location.pathname, panfiloChatState)');
    expect(app).toContain('isChatOpenOnMobile || isJourneyPanfiloStage || isImmersiveTopRoute');
    expect(app).toContain('(isConversationChat || isJourneyPanfiloStage) ? \'hidden\' : \'block\'');
  });
});

describe('interview prep Panfilo chat opens expanded by default', () => {
  it('starts with isExpanded true', () => {
    expect(readSource('src/components/journey/JourneyPrepTab.tsx')).toContain('const [isExpanded, setIsExpanded] = useState(true);');
  });
});