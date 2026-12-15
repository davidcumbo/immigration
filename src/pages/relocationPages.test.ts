import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { PAGE_TITLE_ROUTES } from '../lib/pageTitles';
import { PAGE_ICON_ROUTES } from '../lib/pageIcons';

/**
 * Source rules for the Intelligent Immigration Dashboard (the "Relocação" tab of the Painel de
 * Viagem, /my-journey?tab=relocation) and the AI assessment (/assessment) — the same source-text
 * approach as bundleSplitting.test.ts.
 *
 * The dashboard and the assessment read and write ONLY through the Worker (GET
 * /api/relocation/dashboard, POST /api/ai/tools/run, /api/ai/assessment): no direct Supabase call
 * (the direct-db-audit ceiling), every external link through safeExternalHref, and the routes gated
 * on a session like /my-journey.
 */

const APP_SOURCE = readSource('src/App.tsx');
const JOURNEY_SOURCE = readSource('src/pages/MyJourneyPage.tsx');
const FOLLOW_SOURCE = readSource('src/hooks/useChatFollow.ts');
const RELOCATION_SOURCES = [
  'src/components/relocation/RelocationDashboardView.tsx',
  'src/components/relocation/RelocationDashboardSkeleton.tsx',
  'src/pages/AssessmentPage.tsx',
  'src/components/relocation/RelocationCards.tsx',
  'src/components/relocation/QuickActions.tsx',
  'src/components/relocation/dialogs.tsx',
  'src/components/ai/AssistantProposals.tsx',
  // Modo PANFILO.ai's member screens act only through the Worker's tools; their one read is lib/panfiloRequests.ts.
  'src/components/panfilo/PanfiloRequestTracker.tsx',
  'src/components/panfilo/QuoteRow.tsx',
  'src/components/panfilo/PanfiloAdjustDialog.tsx',
  'src/components/panfilo/QuoteRequestDetails.tsx',
  'src/components/panfilo/QuoteAcceptDetails.tsx',
  'src/components/panfilo/QuoteAdjustDetails.tsx',
  'src/components/panfilo/requestFacts.ts',
  'src/lib/relocationClient.ts',
  'src/lib/assessmentClient.ts',
].map((file) => [file, readSource(file)] as const);
const PREP_SOURCE = readSource('src/components/journey/JourneyPrepTab.tsx');

const exists = (file: string) => fs.existsSync(path.join(process.cwd(), file));

describe('relocation dashboard and assessment pages', () => {
  it('keeps the assessment a lazy route gated on a session, exactly like /my-journey', () => {
    expect(APP_SOURCE).toMatch(/const AssessmentPage = lazy\(/);
    expect(APP_SOURCE).toContain('<Route path="/assessment" element={session ? <AssessmentPage /> : <Navigate to="/auth" replace />} />');
  });

  it('has no page of its own at /relocation: a member is sent to the Relocação tab, a visitor to sign in', () => {
    expect(APP_SOURCE).toContain('<Route path="/relocation" element={session ? <Navigate to="/my-journey?tab=relocation" replace /> : <Navigate to="/auth" replace />} />');
    expect(APP_SOURCE).not.toContain('RelocationDashboardPage');
    expect(exists('src/pages/RelocationDashboardPage.tsx')).toBe(false);
  });

  it('points every link to the dashboard at the tab, not at the old address', () => {
    for (const file of ['src/pages/Dashboard.tsx', 'src/pages/EmigrationProcessPage.tsx', 'src/pages/AssessmentPage.tsx']) {
      const source = readSource(file);
      const pointsAtJourneyTab = source.includes('/my-journey?tab=relocation') || source.includes('/my-journey?tab=${stage.journeyTab}');
      expect(pointsAtJourneyTab, file).toBe(true);
      expect(source, file).not.toMatch(/['"`]\/relocation['"`]/);
    }
  });

  it('has a page title and a mobile header icon registered for the assessment, and none for the address that only redirects', () => {
    expect(PAGE_TITLE_ROUTES).toContainEqual(['/assessment', 'assessTitle']);
    expect(PAGE_TITLE_ROUTES.some(([route]) => route === '/relocation')).toBe(false);
    expect(PAGE_ICON_ROUTES.some(([route]) => route === '/assessment')).toBe(true);
    expect(PAGE_ICON_ROUTES.some(([route]) => route === '/relocation')).toBe(false);
  });

  it.each(RELOCATION_SOURCES)('%s never talks to the database directly', (_file, source) => {
    expect(source).not.toMatch(/supabase\.(from|rpc)\(/);
    expect(source).not.toMatch(/from ['.\/]+lib\/supabase'/);
  });

  it.each(RELOCATION_SOURCES)('%s only renders external links through safeExternalHref', (_file, source) => {
    const hrefs = Array.from(source.matchAll(/href=\{([^}]*)\}/g)).map((match) => match[1]);
    for (const href of hrefs) expect(href).toMatch(/^safeExternalHref\(/);
    expect(source).not.toMatch(/dangerouslySetInnerHTML/);
  });

  it('sends the Worker a bearer token minted by freshAccessToken, never a cached session', () => {
    for (const [file, source] of RELOCATION_SOURCES) {
      if (!file.endsWith('Client.ts')) continue;
      expect(source).toContain("from './freshAccessToken'");
      expect(source).not.toMatch(/getSession\(\)/);
    }
  });

  it('treats the member\'s own click as the confirmation of a write made from a card of the dashboard', () => {
    const view = readSource('src/components/relocation/RelocationDashboardView.tsx');
    expect(view).toContain('runConfirmedTool({ tool, args, language }, async () => true, userId)');
  });
});

describe('the panel has two chats — Panfilo.ai and the interview simulator — and the Relocação tab has none of its own', () => {
  it('names only two assistants in the browser', () => {
    expect(readSource('src/lib/aiAssistantClient.ts')).toContain("export type JourneyAssistant = 'discovery' | 'interview';");
    for (const file of ['src/pages/MyJourneyPage.tsx', 'src/components/journey/JourneyPrepTab.tsx', 'src/components/ai/AssistantProposals.tsx']) {
      expect(readSource(file), file).not.toMatch(/assistant: ['"]dashboard['"]/);
    }
    expect(exists('src/components/relocation/DashboardAssistant.tsx')).toBe(false);
  });

  it('draws no conversation in the Relocação tab: it holds a card that opens Panfilo.ai, and no turn is sent from it', () => {
    for (const file of ['src/components/relocation/RelocationDashboardView.tsx', 'src/components/relocation/RelocationCards.tsx']) {
      const source = readSource(file);
      expect(source, file).not.toContain('aiAssistantClient');
      expect(source, file).not.toContain('streamAssistantTurn');
      expect(source, file).not.toContain('textarea');
    }
    const view = readSource('src/components/relocation/RelocationDashboardView.tsx');
    expect(view).toContain('{onOpenAssistant && <AssistantCard onOpen={onOpenAssistant} />}');
  });

  it('opens the Início chat from the Relocação tab: same conversation, the day\'s summary sent once it is on screen', () => {
    expect(JOURNEY_SOURCE).toContain('onOpenAssistant={panelChatAvailable ? openAssistant : undefined}');
    const open = JOURNEY_SOURCE.slice(JOURNEY_SOURCE.indexOf('const openAssistant = '), JOURNEY_SOURCE.indexOf('useEffect(() => {\n    if (!pendingAssistantPrompt'));
    expect(open).toContain("setActiveTab('overview');");
    expect(open).toContain('if (discoveryMessages.length === 0) handleStartDiscoveryChat();');
    expect(open).toContain('setIsDiscoveryChatOpen(true);');
    expect(open).toContain('if (prompt) setPendingAssistantPrompt(prompt);');
    // The summary joins the stored history: it waits for the chat to be open and for that history to be on screen.
    expect(JOURNEY_SOURCE).toContain('if (!pendingAssistantPrompt || !isDiscoveryChatOpen || discoveryMessages.length === 0 || isDiscoverySending) return;');
    expect(JOURNEY_SOURCE).toContain('if (!handleSendDiscoveryMessage(pendingAssistantPrompt)) return;');
  });

  it('shows the proposals of the chat as cards the member confirms, and refreshes the tabs once one is applied', () => {
    // The chat's turns hand an answer's proposals to the cards once it is on screen whole; each card sits under its answer.
    expect(readSource('src/components/panfilo/PanfiloJourneyKeepAlive.tsx')).toContain('proposals: assistantProposals,');
    expect(JOURNEY_SOURCE).toContain('<AssistantProposalCards');
    expect(JOURNEY_SOURCE).toContain('void fetchData(user.id, { silent: true });');
    expect(JOURNEY_SOURCE).toContain('invalidateJourneyCache(user.id);');
    // The line "Alteração aplicada." ends with the member's next message; a new conversation
    // (Muse "Nova conversa"), or a reset of the whole process, forgets the cards of the old one.
    expect(JOURNEY_SOURCE).toContain('assistantProposals.clearNotice();\n    if (overrideText === undefined) setDiscoveryInput(\'\');');
    expect(JOURNEY_SOURCE.match(/assistantProposals\.clear\(\);/g)).toHaveLength(3);
    expect(readSource('src/components/ai/AssistantProposals.tsx')).toContain('confirmToken: proposal.token');
  });

  it('keeps the words on its rows and buttons on a phone, where a pill with an icon is otherwise a bare circle (surface.css)', () => {
    const card = JOURNEY_SOURCE.slice(JOURNEY_SOURCE.indexOf("profile?.planning_stage === 'has_plans' && panelChatAvailable"));
    // The panel is a list of labelled rows (as Settings is): the words are always there, at every width.
    expect(card).toContain("<TopicRow icon={MessageSquare} label={discoveryMessages.length > 0 ? t('continueConversation') : t('panfiloPanelOpen')} onOpen={() => openAssistant()} />");
    expect(card).toContain("<TopicRow icon={Sparkles} label={t('relocBriefingButton')} onOpen={() => openAssistant(t('relocBriefingPrompt'))} />");
    const proposals = readSource('src/components/ai/AssistantProposals.tsx');
    expect(proposals.match(/ui-pill--keep-label/g)).toHaveLength(2);
  });

  it('opens the Travel Dashboard on the Panfilo.ai chat page (one PanfiloChatHeader, never stacked on PageHeader)', () => {
    expect(JOURNEY_SOURCE).toContain('showPanfiloChatPage');
    expect(JOURNEY_SOURCE).toContain('chatFocus={showPanfiloChatPage}');
    // Muse travel footer (Chat / Ideas / Goals / Library) stays on the Panfilo chat page.
    expect(JOURNEY_SOURCE).not.toContain('hideBottomNav');
    expect(JOURNEY_SOURCE).toContain('if (showPanfiloChatPage) return null');
    expect(JOURNEY_SOURCE).toContain('{showPanfiloChatPage && (');
    expect(JOURNEY_SOURCE).toContain('<PanfiloChatHeader');
    expect(JOURNEY_SOURCE).toContain('title="Panfilo.ai"');
    expect(JOURNEY_SOURCE).toContain("subtitle={t('myJourney')}");
    expect(JOURNEY_SOURCE).toContain('museHeaderMenuItems');
    // Visible travel menu (hamburger) opens the Muse sidebar / drawer.
    expect(JOURNEY_SOURCE).toContain('onMenu={() => openMuseMenuRef.current()}');
    expect(JOURNEY_SOURCE).toContain("menuOpenLabel={t('journeyMuseExpandSidebar')");
  });

  it('declares openMuseMenuRef before every early return (Rules of Hooks)', () => {
    // #719 put useRef after `return <JourneySkeleton />`; loading→ready then threw
    // and RouteErrorBoundary showed "Something went wrong" on Travel Dashboard.
    const refAt = JOURNEY_SOURCE.indexOf('const openMuseMenuRef = useRef');
    const skeletonAt = JOURNEY_SOURCE.indexOf('return <JourneySkeleton />');
    const launchShellAt = JOURNEY_SOURCE.indexOf('<PanfiloOpeningShell');
    expect(refAt).toBeGreaterThan(-1);
    expect(skeletonAt).toBeGreaterThan(-1);
    expect(refAt).toBeLessThan(skeletonAt);
    expect(refAt).toBeLessThan(launchShellAt);
  });

  it('only scroll-locks the document on the Panfilo chat page — Library / Planning must stay scrollable', () => {
    expect(JOURNEY_SOURCE).toContain('isDiscoveryExpanded && museSurface === \'chat\' && isDiscoveryChatOpen');
    expect(JOURNEY_SOURCE).not.toContain("useScrollLock(isDiscoveryExpanded, 'MyJourneyDiscovery')");
  });

  it('never paints invented confirmation-card apologies (or orphan tails) in the journey chat', () => {
    expect(JOURNEY_SOURCE).toContain('isInventedCardApologyOnly');
    expect(JOURNEY_SOURCE).toContain('stripInventedCardApology');
    expect(JOURNEY_SOURCE).toContain('!isInventedCardApologyOnly(message.content)');
  });

  it('shows the orientation card as a modal over chat only before the first Panfilo conversation', () => {
    expect(JOURNEY_SOURCE).toContain('hasPanfiloHistory');
    expect(JOURNEY_SOURCE).toContain('showOrientationModal');
    expect(JOURNEY_SOURCE).toContain("museConversations.length > 0 || discoveryMessages.length > 0");
    expect(JOURNEY_SOURCE).toContain('!hasPanfiloHistory');
    expect(JOURNEY_SOURCE).toContain("<Modal title={t('jnyEntryHeading')}");
    // Never as an inline overview section once a chat exists (or before — it is modal-only).
    expect(JOURNEY_SOURCE).not.toContain("<h2 className=\"ui-list-heading\">{t('jnyEntryHeading')}</h2>");
  });

  it('keeps Muse actions on the Painel PageHeader for Library / tools (back + myJourney + right)', () => {
    expect(JOURNEY_SOURCE).toContain('backTo="/"');
    expect(JOURNEY_SOURCE).toContain('title={t(\'myJourney\')}');
    expect(JOURNEY_SOURCE).toContain('journeyMuseNewChat');
    expect(JOURNEY_SOURCE).toContain('journeyMuseConversations');
    expect(JOURNEY_SOURCE).toContain('restartProcess');
  });

  it('opens the Painel de Viagem with the profile readiness in the card that names the member, and Panfilo above the tools (owner, 2026-11-01)', () => {
    const at = (needle: string) => {
      const index = JOURNEY_SOURCE.indexOf(needle);
      expect(index, needle).toBeGreaterThan(-1);
      return index;
    };
    const identity = at('onClick={handleOpenProfileWizard}>\n                  <span className="settings-avatar">');
    const readiness = at("<span className=\"ui-list-title\">{t('profileReadinessAI')}</span>");
    const panfilo = at("<h2 className=\"ui-list-heading\">{t('panfiloPanelTitle')}</h2>");
    const process = at("<h2 className=\"ui-list-heading\">{t('jnyProcessHeading')}</h2>");
    const tools = at("<h2 className=\"ui-list-heading\">{t('hubYourTools')}</h2>");
    const nextAction = at("onClick={handlePrimaryJourneyAction}");
    expect(identity).toBeLessThan(readiness);
    // The readiness is in the identity card (before the first group's heading), and nowhere else on the page.
    expect(readiness).toBeLessThan(panfilo);
    expect(JOURNEY_SOURCE.match(/profileReadinessAI'\)\}<\/span>/g)).toHaveLength(1);
    expect(panfilo).toBeLessThan(process);
    expect(process).toBeLessThan(nextAction);
    expect(nextAction).toBeLessThan(tools);
    expect(JOURNEY_SOURCE).not.toContain("<h2 className=\"ui-list-heading\">{t('journeyNextAction')}</h2>");
    expect(JOURNEY_SOURCE).not.toContain("<h2 className=\"ui-list-heading\">{t('profile')}</h2>");
    // One list, not two stacked ones: the entry screen has a single `ui-list-page` for the overview tab.
    expect(JOURNEY_SOURCE).not.toContain('className="ui-list-page mb-2.5"');
  });

  it('offers "Adicionar documento" in the Documentos entry, and the dialog asks for the level itself (owner, 2026-11-01)', () => {
    const entry = JOURNEY_SOURCE.slice(JOURNEY_SOURCE.indexOf("aria-label={t('jnyDocCenter')}"));
    const addRow = "<AddRow label={t('addDocument')} onAdd={() => setIsAddingDocument({ level: 1 })} guide=\"journey-add-document\" />";
    // The first row of the entry's card, before the personalised list and the levels.
    expect(entry.indexOf(addRow)).toBeGreaterThan(-1);
    expect(entry.indexOf(addRow)).toBeLessThan(entry.indexOf("label={`${t('levelOne')}: ${t('origin')}`}"));
    // The dialog the row opens lets the member pick Origem or Destino, and files the document under that level.
    const dialog = JOURNEY_SOURCE.slice(JOURNEY_SOURCE.indexOf('{isAddingDocument && ('));
    expect(dialog).toContain('<UiSegmented<DocumentLevelChoice>');
    expect(dialog).toContain('onChange={(choice) => setIsAddingDocument({ level: Number(choice) })}');
    expect(JOURNEY_SOURCE).toContain('level: isAddingDocument.level,');
  });

  it('refreshes the tabs in place after a change is applied: from the database, with no skeleton, and without touching the conversation on screen', () => {
    expect(JOURNEY_SOURCE).toContain('const fetchData = async (userIdToFetch?: string, options: { silent?: boolean } = {}) => {');
    expect(JOURNEY_SOURCE).toContain('const memoryHit = !options.silent && JOURNEY_CACHE.data');
    expect(JOURNEY_SOURCE).toContain('const cached = options.silent ? null : memoryHit');
    expect(JOURNEY_SOURCE).toContain('if (!options.silent) setLoading(true);');
    // The member can confirm a card while the answer that proposed it is still being written: the stored copy is older than the screen.
    expect(JOURNEY_SOURCE).toContain('if (!options.silent) void loadDiscoveryConversation();');
    expect(JOURNEY_SOURCE).toContain('if (!options.silent) showStoredDiscoveryRows(discoveryMessagesRes.data);');
  });

  it('keeps the chat of a member with a plan on the one conversation the exploring member has', () => {
    // No second chat card for a member with a plan: Muse Chat draws the same conversation for every stage.
    expect(JOURNEY_SOURCE).toContain('showPanfiloChatPage');
    expect(JOURNEY_SOURCE).toContain('{showPanfiloChatPage && (');
    expect(JOURNEY_SOURCE).not.toContain("profile?.planning_stage === 'exploring' && discoveryMessages.length > 0 && isDiscoveryChatOpen");
    // The opening shown here is the one the server stores, picked from the same stage.
    expect(JOURNEY_SOURCE).toContain("profile?.planning_stage === 'exploring' ? discoveryOpeningFor(language) : getPanelOpening(language)");
  });

  it('draws the plan tools only where the server can run them: the account kept on the old /api/chat path gets the chat it had', () => {
    expect(JOURNEY_SOURCE).toContain("const panelChatAvailable = discoveryEngineRef.current !== 'legacy';");
    expect(JOURNEY_SOURCE).toContain("profile?.planning_stage === 'has_plans' && panelChatAvailable && !isDiscoveryChatOpen");
  });

  it('keeps the name of the chat readable on a phone: Panfilo.ai + Travel Dashboard in PanfiloChatHeader', () => {
    expect(JOURNEY_SOURCE).toContain('title="Panfilo.ai"');
    expect(JOURNEY_SOURCE).toContain("subtitle={t('myJourney')}");
    expect(JOURNEY_SOURCE).toContain('museHeaderMenuItems');
    expect(JOURNEY_SOURCE).toContain("onSelect: () => void handleSendDiscoveryMessage(t('relocBriefingPrompt'))");
    expect(JOURNEY_SOURCE).toContain('<PanfiloChatHeader');
    const composer = JOURNEY_SOURCE.slice(JOURNEY_SOURCE.indexOf('<PanfiloComposer'), JOURNEY_SOURCE.indexOf('<PanfiloComposer') + 900);
    expect(composer).not.toContain('plusItems');
    // The usage is a thin line left of the microphone (PanfiloUsageLine), never a figure in the header.
    expect(composer).toContain('usage={discoveryAiUsage}');
  });

  it('puts the chat\'s message list at its newest line every time it mounts — it mounts again with the Início tab, when no state changed', () => {
    expect(JOURNEY_SOURCE).toContain('ref={discoveryFollow.setList}');
    expect(FOLLOW_SOURCE).toMatch(/const setList = useCallback\(\(node: HTMLDivElement \| null\) => \{\n\s+list\.current = node;\n\s+if \(!node\) return;\n\s+following\.current = true;\n\s+node\.scrollTop = node\.scrollHeight;/);
  });

  it('scrolls the chat\'s own message list to its newest line — before the paint, and only while the member is at its end — and the page only when the member asked for the chat from another tab', () => {
    // scrollIntoView moves every scrollable ancestor too: it threw the member down to the panel as soon as the conversation loaded.
    expect(JOURNEY_SOURCE).toContain('onScroll={discoveryFollow.onScroll}');
    expect(FOLLOW_SOURCE).toContain('useLayoutEffect(() => {');
    expect(FOLLOW_SOURCE).toContain('if (node && following.current) node.scrollTop = node.scrollHeight;');
    // The page itself moves in two places, both asked for: the chat opened from another tab, and a tab opened from a card.
    const calls = JOURNEY_SOURCE.match(/\.scrollIntoView\(/g) ?? [];
    expect(calls).toHaveLength(2);
    expect(JOURNEY_SOURCE).toContain("discoveryChatCardRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });");
    expect(JOURNEY_SOURCE).toContain("tabStripRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })");
  });
});

describe('Modo PANFILO.ai in the panel: the tracker, the closed ads and the links that open the chat', () => {
  it('closes the sponsored card on both Panfilo surfaces while a request is open, from the one shared read', () => {
    expect(JOURNEY_SOURCE).toContain('closed: isPanfiloClosedFor(profile) || panfiloRequests.hasOpen,');
    expect(PREP_SOURCE).toContain("closed: chatRole === 'asylum_agent' || isPanfiloClosedFor(profile) || panfiloRequests.hasOpen,");
    for (const source of [JOURNEY_SOURCE, PREP_SOURCE]) expect(source).toContain('const panfiloRequests = usePanfiloRequests();');
  });

  it('pins the request in progress between the chat\'s header and its message list, outside what the list follows', () => {
    const tracker = JOURNEY_SOURCE.indexOf('<PanfiloRequestTracker variant="chat" onPropose={assistantProposals.propose} onExpandedChange={setDiscoveryTrackerExpanded} />');
    expect(tracker).toBeGreaterThan(JOURNEY_SOURCE.indexOf('ref={discoveryChatCardRef}'));
    expect(tracker).toBeLessThan(JOURNEY_SOURCE.indexOf('ref={discoveryFollow.setList}'));
    const follow = JOURNEY_SOURCE.slice(JOURNEY_SOURCE.indexOf('const discoveryFollow = useChatFollow('), JOURNEY_SOURCE.indexOf(');', JOURNEY_SOURCE.indexOf('const discoveryFollow = useChatFollow(')));
    expect(follow).not.toContain('panfiloRequests');
    // A card the tracker minted has no message of its own: it stays reachable at the end of the list (the orphan branch).
    expect(JOURNEY_SOURCE).toContain('{proposalCards(assistantProposals.proposals.filter((card) => !discoveryMessages.some((msg) => msg.id === card.messageId)))}');
  });

  it('lets Panfilo speak first when a specialist answers — one answer at a time, never over an answer being written, a failed question or a draft — and never shows or reads the hidden question as the member\'s', () => {
    expect(JOURNEY_SOURCE).toContain("if (!discoveryHistoryReady || discoveryEngineRef.current !== 'v2' || isDiscoverySending || discoveryInput.trim()) return;");
    expect(JOURNEY_SOURCE).toContain('if (discoveryTurn.pending || discoveryTurn.loadFailed || discoveryTurn.limitError) return;');
    expect(JOURNEY_SOURCE).toContain('panfiloEvent: { recipientId: update.recipientId }');
    // Asked once per page: a stored one is found among the messages under the id derived from the answer.
    expect(JOURNEY_SOURCE).toContain('!panfiloUpdatesAsked.current.has(id) && !discoveryMessages.some((message) => message.id === id)');
    expect(JOURNEY_SOURCE).toContain('{shownDiscoveryMessages.map((msg, index) => {');
    expect(JOURNEY_SOURCE).toContain('isDiscoveryUnderstandingConfirmed(shownDiscoveryMessages)');
    expect(JOURNEY_SOURCE).toContain('readPanfiloConversation(shownDiscoveryMessages,');
    expect(JOURNEY_SOURCE).not.toContain('{discoveryMessages.map(');
  });

  it('keeps the Painel de Viagem as wide as the chat\'s composer on a computer, and its full-screen chats in that column, never over the platform\'s sidebar', () => {
    const css = readSource('src/panfiloChat/panfiloChat.css');
    expect(JOURNEY_SOURCE).toContain("'ui-shell ui-shell--column'");
    expect(JOURNEY_SOURCE).toContain("showPanfiloChatPage ? 'flex flex-col flex-1 min-h-0'");
    expect(readSource('src/components/ui/surface.css')).toContain('.ui-shell--column { max-width: calc(48rem + 2 * var(--ui-gutter)); }');
    // The full-screen chat starts where the main column does (App.tsx's padding beside the sidebar), and is the
    // composer's 48rem plus its 24px sides, centred as the page's column is.
    expect(APP_SOURCE).toContain('"md:pl-[296px] lg:pl-[392px]"');
    expect(css).toMatch(/@media \(min-width: 768px\) \{\s*\.pf-fullscreen \{ top: 2rem; left: 296px; right: 0; bottom: 0; height: calc\(100vh - 2rem\); max-width: 51rem; margin: 0 auto; \}\s*\}/);
    expect(css).toMatch(/@media \(min-width: 1024px\) \{\s*\.pf-fullscreen \{ left: 392px; \}\s*\}/);
    // Interview prep still uses pf-fullscreen; Muse Chat uses the shell column instead.
    expect(PREP_SOURCE).toContain('"pf-fullscreen"');
    expect(JOURNEY_SOURCE).toContain('journey-muse-chat');
    expect(JOURNEY_SOURCE).not.toContain('md:left-56');
    expect(PREP_SOURCE).not.toContain('md:left-56');
  });

  it('lines the full-screen chat up on a computer: the header, the tracker and the questions in the composer\'s 48rem column', () => {
    expect(readSource('src/panfiloChat/panfiloChat.css')).toMatch(/@media \(min-width: 768px\) \{\s*\.pf-header--floating \{ padding-left: max\(24px, calc\(\(100% - 48rem\) \/ 2\)\); padding-right: max\(24px, calc\(\(100% - 48rem\) \/ 2\)\); \}/);
    expect(readSource('src/panfiloChat/panfiloChat.css')).toMatch(/\.pf-composer \{\s*width: 100%; max-width: 48rem; margin: 0 auto;/);
    // The list and the tracker keep the composer's 24px sides, so the four edges are one.
    expect(JOURNEY_SOURCE).toContain('"panfilo-chat px-4 py-6 sm:px-6 bg-background');
    expect(JOURNEY_SOURCE).toContain('"overflow-y-auto border-b border-border/70 bg-background px-4",\n                      isDiscoveryExpanded ? "sm:mx-6 sm:px-0" : "sm:px-6",');
    expect(JOURNEY_SOURCE).toContain('<div className={cn(isDiscoveryExpanded && "mx-auto w-full max-w-3xl")}>');
    expect(JOURNEY_SOURCE).toContain('isUser && isDiscoveryExpanded && "mx-auto max-w-3xl"');
    expect(PREP_SOURCE).toContain("isUser && isExpanded ? 'mx-auto max-w-3xl' : ''");
  });

  it('opens Panfilo.ai from a notification (?pedido=) or a directory (?panfilo=) once the conversation was read, drops the flags, and never reads a prompt from the address', () => {
    // The effect waits for the one flag that says the conversation was read (set once by loadDiscoveryConversation).
    const anchor = "if (!discoveryHistoryReady || (!searchParams.has('pedido') && !searchParams.has('panfilo'))) return;";
    expect(JOURNEY_SOURCE).toContain(anchor);
    const effect = JOURNEY_SOURCE.slice(JOURNEY_SOURCE.indexOf(anchor));
    expect(effect.slice(0, 400)).toContain('openAssistant();');
    expect(effect.slice(0, 400)).toContain("next.delete('pedido');");
    expect(effect.slice(0, 400)).toContain("next.delete('panfilo');");
    expect(effect.slice(0, 400)).toContain('}, { replace: true });');
    expect(JOURNEY_SOURCE).toContain('setDiscoveryHistoryReady(true);');
    expect(JOURNEY_SOURCE).not.toMatch(/searchParams\.get\(['"](prompt|message|q|text)['"]\)/);
    for (const file of ['src/pages/SpecialistsPage.tsx', 'src/pages/ServicesPage.tsx']) {
      expect(readSource(file), file).toContain('to="/my-journey?tab=overview&panfilo=1"');
    }
  });
});

describe('the Painel de Viagem draws each thing once, and its places link to each other', () => {
  const CARDS = readSource('src/components/relocation/RelocationCards.tsx');
  const VIEW = readSource('src/components/relocation/RelocationDashboardView.tsx');
  const EXTRA = readSource('src/components/journey/JourneyExtraTab.tsx');
  const FINANCIAL = readSource('src/components/journey/JourneyFinancialTab.tsx');

  it('opens the tab the address names, from anywhere: the address is the one source of the open tab', () => {
    expect(JOURNEY_SOURCE).toContain("const activeTab = parseJourneyTab(searchParams.get('tab'));");
    expect(JOURNEY_SOURCE).not.toMatch(/useState<JourneyTab>/);
    // Switching tabs rewrites ?tab= in place, and a handler that ends after the member left does not bring them back.
    expect(JOURNEY_SOURCE).toMatch(/if \(!pageMountedRef\.current\) return;\n\s+setSearchParams\(/);
    expect(JOURNEY_SOURCE).toContain('}, { replace: true });');
  });

  it('draws the stage and the overall progress once, above the tabs: the Relocação overview links to the process instead', () => {
    expect(CARDS).not.toContain('reloc-stepper');
    expect(CARDS).not.toContain('STAGE_IDS');
    expect(CARDS).toContain('<Link to="/process" className="reloc-btn reloc-btn--sm">{t(\'relocSeeProcess\')}</Link>');
  });

  it('keeps one list of tasks — the action plan — and the Mais tab opens it', () => {
    expect(VIEW).toContain('all={payload?.allTasks ?? null}');
    expect(EXTRA).not.toMatch(/handleAddTask|handleToggleTask|tasks\.map/);
    expect(EXTRA).toContain('onOpen={onOpenActionPlan}');
    expect(JOURNEY_SOURCE).toContain("onOpenActionPlan={() => openTabFromCard('relocation')}");
    expect(JOURNEY_SOURCE).not.toMatch(/from\('journey_tasks'\)\.(insert|update)\(/);
  });

  it('summarises documents and expenses in the Relocação tab and opens their own tabs for the rest', () => {
    expect(VIEW).toContain("onOpen={() => openTab('documents')}");
    expect(VIEW).toContain("onOpenExpenses={() => openTab('financial')}");
    expect(JOURNEY_SOURCE).toContain('onOpenTab={openTabFromCard}');
  });

  it('leaves notifications to the app\'s bell: no second list of them in the tab', () => {
    expect(CARDS).not.toContain('NotificationsCard');
    expect(VIEW).not.toContain('NotificationsCard');
  });

  it('makes the alerts of the Início tab open the tab that deals with them, in words that read once', () => {
    expect(JOURNEY_SOURCE).not.toContain("{t('onLevel')} {t('levelOne')}");
    // A missing document is the next action on the process card, not a second alert.
    expect(JOURNEY_SOURCE).toContain("case 'documents':");
    expect(JOURNEY_SOURCE).not.toContain("openTabFromCard('documents');");
    expect(JOURNEY_SOURCE).toContain("onClick={() => openTabFromCard('financial')}");
  });

  it('reads every amount of the journey in the plan\'s own currency, never a fixed one', () => {
    for (const [file, source] of [['MyJourneyPage', JOURNEY_SOURCE], ['JourneyFinancialTab', FINANCIAL]] as const) {
      expect(source, file).not.toContain("currency: 'USD' })");
    }
    expect(FINANCIAL.match(/formatJourneyMoney\(/g)).toHaveLength(5);
  });
});
