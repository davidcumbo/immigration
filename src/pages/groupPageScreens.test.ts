import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The group page's information, members and rules are screens of the page (?section=), as Settings has its own — the
 * page asserted on its source (ChatGroupPage has no component harness). What these guard: Back returns to the group,
 * the topic's conversation is never unmounted by opening one, and the old overlays are gone.
 */
const PAGE = readSource('src/pages/ChatGroupPage.tsx');

describe('the group page opens its screens by ?section=', () => {
  it('reads the screen through the shared hook, and shows the member list only to whoever manages the group', () => {
    expect(PAGE).toContain('useSectionScreen(GROUP_SECTIONS)');
    expect(PAGE).toContain('const screen = visibleGroupScreen(section, isCreator);');
  });

  it('opens a sent image above the chat, which is itself portaled onto the page', () => {
    expect(PAGE).toContain('className="topic-photo"');
    expect(PAGE).toContain("style={{ top: 'max(10px, env(safe-area-inset-top))' }}");
    expect(PAGE).not.toContain('modalImage && createPortal(');
  });

  it('keeps the computer chat the same shape as the phone', () => {
    expect(PAGE).toContain('ref={setChatFrame}');
    expect(PAGE).not.toContain('sm:max-w-[72%]');
    expect(PAGE).not.toContain('sm:items-center sm:justify-center');
    expect(PAGE).not.toContain('sm:max-w-lg');
  });

  it('pins the open chat from the header, including Geral', () => {
    expect(PAGE).toContain('aria-pressed={thisChatPinned}');
    expect(PAGE).toContain('pinned_group_chat_id: id');
    expect(PAGE).not.toContain("isMember === true && activeTopic.id !== 'general'");
  });

  it('nests reply previews inside the message card; the composer reply bar stays topic-coloured', () => {
    // In-thread quote sits inside the bubble (imsg-bubble-reply); composer banner stays topic-reply.
    expect(PAGE).toContain('imsg-bubble-reply');
    expect(PAGE).toContain('className="topic-reply"');
    expect(PAGE).not.toContain('className="topic-quote"');
    expect(PAGE).not.toContain('bg-surface-2 rounded-xl border border-border');
  });

  it('floats the writing field as dark glass, clear of the last message', () => {
    expect(PAGE).toContain('className="topic-input ui-liquid ');
    expect(PAGE).not.toContain('ui-liquid--float');
    expect(PAGE).toContain("placeholder={t('topicSayPlaceholder')}");
    expect(PAGE).not.toContain('commentPlaceholder');
    expect(PAGE).toContain('<textarea');
    expect(PAGE).toContain('enterKeyHint="enter"');
    expect(PAGE).not.toContain('void handleSendMessage()');
    expect(PAGE).toContain('className="topic-message-text"');
    expect(PAGE).toContain('className="topic-actions"');
    expect(PAGE).toContain('setAudioReady(true)');
    expect(PAGE).toContain("data-audio={showAudio ? 'true' : undefined}");
    expect(PAGE).toContain('className="topic-input ');
  });

  it('opens a topic under the same bar an organization page uses', () => {
    // Open lupa adds ui-bar--search-open (Back + Close/Search only) — same market/org bar.
    expect(PAGE).toContain("cn('ui-bar market-bar org-bar', showSearch && 'ui-bar--search-open')");
    expect(PAGE).not.toContain('topic-bar');
  });

  it('draws a screen under the platform\'s bar, with Back going to the group', () => {
    expect(PAGE).toContain('<PageHeader showOnMobile onBack={() => screenBack(() => openScreen(null))} title={t(GROUP_SCREENS[screen].labelKey)} />');
    expect(PAGE).toContain("<GroupInfoScreen");
    expect(PAGE).toContain("<GroupMembersScreen");
    expect(PAGE).toContain("{screen === 'rules' && <GroupRulesScreen />}");
  });

  it('hides the page under a screen instead of unmounting it, so the conversation keeps its messages, draft and place', () => {
    expect(PAGE).toContain("className={screen !== null ? 'hidden' : 'flex flex-col min-h-[calc(100vh-32px)]");
    expect(PAGE).toContain('hiddenChatScroll');
  });

  it('releases the full-chat scroll lock while a screen is open, because a screen is a page to scroll', () => {
    expect(PAGE).toContain("useScrollLock(topicChatOpen, 'ChatGroupFullChat');");
  });

  it('reads the member list as its screen opens, wherever the screen was opened from', () => {
    expect(PAGE).toMatch(/useEffect\(\(\) => \{\s*if \(screen === 'members'\) void fetchMembersList\(0\);\s*\}, \[screen, id\]\);/);
    expect(PAGE).toContain('const [loadingMembers, setLoadingMembers] = useState(true);');
  });

  it('opens the rules and the members from the group\'s own controls and from the topic\'s menu', () => {
    expect(PAGE).toContain("onClick={() => openScreen('info')}");
    expect(PAGE.match(/openScreen\('rules'\)/g)!.length).toBeGreaterThanOrEqual(3);
    expect(PAGE.match(/openScreen\('members'\)/g)!.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps no overlay of its own for them any more', () => {
    for (const gone of ['showRulesModal', 'showMembersModal', 'showGroupMenu', 'data-testid="group-menu"']) {
      expect(PAGE).not.toContain(gone);
    }
  });
});

describe('the surfaces around the conversation are rows of the platform\'s list', () => {
  it('lists the topics as one card of rows, the member\'s way to a new topic first', () => {
    expect(PAGE).toContain('<div className="ui-card" data-testid="group-topics">');
    expect(PAGE).toContain("<GroupRow icon={Plus} accent label={t('groupNewTopic') || 'Novo tema'} onClick={() => setShowTopicSelector(true)} />");
  });

  it('switches between topics and videos with the segmented control', () => {
    expect(PAGE).toContain("<UiSegmented<'topics' | 'content'>");
  });

  it('draws no emoji in the interface', () => {
    expect(PAGE).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });
});
