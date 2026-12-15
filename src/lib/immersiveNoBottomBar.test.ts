import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Owner (2026-12-14): immersive canvases must not leave a pale Layout
 * `bg-background` strip under the home indicator — same class of bug fixed on
 * /compose (#691). Splash, Shorts, join landing, /auth, and open chats paint full-bleed.
 */
describe('immersive surfaces — no pale bottom bar', () => {
  it('splash has no foot brand strip and covers 100dvh/svh', () => {
    const html = readSource('index.html');
    expect(html).not.toContain('<p>HIMMIH TRIP</p>');
    expect(html).toMatch(/html\[data-standalone-boot\] #boot-splash[\s\S]*?min-height:\s*100dvh/);
    expect(html).toMatch(/html\[data-standalone-boot\] #boot-splash[\s\S]*?min-height:\s*100svh/);
    // Continuous canvas through the home-indicator inset (same dock class as topic chat).
    expect(html).toMatch(/html\[data-standalone-boot\] #boot-splash[\s\S]*?box-shadow:\s*0 100px 0 100px #000000/);
    expect(html).toMatch(/html\[data-standalone-boot\]\[data-mode="pink"\] #boot-splash[\s\S]*?box-shadow:\s*0 100px 0 100px #FDE7F0/);
    expect(html).toMatch(/html\[data-standalone-boot\][\s\S]*?#root \{[\s\S]*?background:\s*#000000/);
  });

  it('compose stays fixed inset (reference)', () => {
    const css = readSource('src/components/compose/notesCompose.css');
    expect(css).toMatch(/\.notes-compose \{[\s\S]*?position:\s*fixed/);
    expect(css).toContain('inset: 0');
  });

  it('Shorts is fixed inset and main does not reserve FAB padding', () => {
    const page = readSource('src/pages/ShortsPage.tsx');
    const app = readSource('src/App.tsx');
    expect(page).toContain('fixed inset-0');
    expect(page).not.toContain('h-[100dvh]');
    expect(app).toContain('!isBareRoute && !isShortsRoute && "pb-[calc(1.25rem+44px+0.5rem+env(safe-area-inset-bottom))] md:pb-0"');
    expect(app).toContain('(isBareRoute || isShortsRoute || isConversationChat || isJourneyPanfiloStage) ? \'bg-transparent\' : \'bg-background\'');
  });

  it('join landing and /auth paint full-bleed over the safe area', () => {
    const landing = readSource('src/components/publicLanding.css');
    const auth = readSource('src/pages/auth.css');
    expect(landing).toMatch(/\.landing \{[\s\S]*?position:\s*fixed/);
    expect(landing).toContain('inset: 0');
    expect(auth).toMatch(/\.auth-page \{[\s\S]*?position:\s*fixed/);
    expect(auth).toContain('inset: 0');
    expect(auth).toMatch(/\.auth-join-backdrop \{[\s\S]*?background:\s*#000000/);
  });

  it('group topic chat and DM paint full-bleed (no Layout paper strip)', () => {
    const app = readSource('src/App.tsx');
    const skin = readSource('src/pages/topicChatSkin.css');
    const group = readSource('src/pages/ChatGroupPage.tsx');
    const messages = readSource('src/pages/MessagesPage.tsx');
    expect(app).toContain('(isBareRoute || isShortsRoute || isConversationChat || isJourneyPanfiloStage) ? \'bg-transparent\' : \'bg-background\'');
    expect(app).toContain("location.pathname.startsWith('/chat-group') && searchParams.has('topic')");
    expect(skin).toMatch(/\.topic-skin \{[\s\S]*?min-height:\s*100dvh/);
    expect(skin).toMatch(/\.topic-skin \{[\s\S]*?min-height:\s*100svh/);
    expect(skin).toContain('box-shadow: 0 100px 0 100px var(--topic-bg)');
    // Room dock under the glass (Panfilo/DM continuity — no transparent cut bar).
    expect(skin).toMatch(/\.topic-composer \{[\s\S]*?background:\s*var\(--imsg-bg\)/);
    expect(group).toContain('root.style.backgroundColor = bg');
    expect(group).toContain('document.body.style.backgroundColor = bg');
    expect(messages).not.toMatch(/(?:^|[\s"'])h-\[100dvh\]/);
    expect(messages).toContain('min-h-[100dvh] min-h-[100svh]');
    expect(messages).toContain("boxShadow: '0 100px 0 100px var(--imsg-bg)'");
  });

  it('every floating bottom dock paints its continuous canvas', () => {
    const skin = readSource('src/pages/topicChatSkin.css');
    const imsg = readSource('src/pages/messagesIos.css');
    const panfilo = readSource('src/panfiloChat/panfiloChat.css');
    const biz = readSource('src/business/panfilo/panfilo.css');
    const muse = readSource('src/components/journey/journeyMuse.css');
    expect(skin).toMatch(/\.topic-composer \{[\s\S]*?background:\s*var\(--imsg-bg\)/);
    expect(imsg).toMatch(/\.imsg-composer \{[^}]*background:\s*var\(--imsg-bg\)/);
    expect(imsg).toMatch(/\.imsg-bottombar \{[\s\S]*?background:\s*var\(--imsg-bg\)/);
    expect(panfilo).toMatch(/\.pf-fullscreen > \.pf-composer-wrap[\s\S]*?background:\s*var\(--color-background\)/);
    expect(biz).toMatch(/\.pf-dock \{[^}]*background:\s*var\(--biz-bg\)/);
    expect(muse).toMatch(/\.journey-muse__bottom \{[\s\S]*?background:\s*var\(--color-background/);
  });
});
