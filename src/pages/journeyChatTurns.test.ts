import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

// There is no rendering harness for these two pages, so their wiring is checked in the source —
// the behaviour itself is tested in useAssistantTurn.test.tsx and AssistantTurnNotice.test.tsx.
const JOURNEY = readSource('src/pages/MyJourneyPage.tsx');
const PREP = readSource('src/components/journey/JourneyPrepTab.tsx');

/** The body of `fetchData`'s uncached Promise.all: what the page waits for before it leaves its skeleton. */
function pageDataRead(source: string): string {
  const start = source.indexOf('// Fetch all data in parallel');
  return source.slice(start, source.indexOf(']);', start));
}

const KEEPALIVE = readSource('src/components/panfilo/PanfiloJourneyKeepAlive.tsx');

describe('both journey chats run their turns through the one shared hook', () => {
  it('the Painel chat turn lives in the keep-alive host; the interview prep tab calls useAssistantTurn on the page', () => {
    expect(JOURNEY).toContain('useJourneyPanfiloTurn');
    expect(JOURNEY).not.toContain('useAssistantTurn({');
    expect(KEEPALIVE).toContain('useAssistantTurn({');
    expect(JOURNEY).toContain('<AssistantTurnNotice');
    expect(PREP).toContain('useAssistantTurn({');
    expect(PREP).toContain('<AssistantTurnNotice');
    for (const source of [JOURNEY, PREP]) {
      expect(source).not.toContain('streamAssistantTurn(');
      expect(source).not.toContain('startAiRequest');
      expect(source).not.toContain('AssistantUnavailableError');
    }
  });

  it('never says a failed answer twice: the row, and no toast with the same failure', () => {
    expect(JOURNEY).not.toContain("addToast(err?.message || t('discoveryReplyFailed')");
    expect(PREP).not.toContain('Falha ao enviar mensagem para a simulacao.');
    expect(PREP).not.toContain('Falha ao enviar o documento para análise.');
  });

  it('keeps the typed text when a question is refused: the box is emptied only once it is on its way', () => {
    expect(JOURNEY).toContain("if (!discoveryTurn.send({ question, conversation: [...discoveryMessages, question] })) return false;");
    expect(PREP).toContain('if (prepTurn.send({ question, conversation: [...messages, question] })) {\n      chatFollow.follow();\n      setInputMessage(\'\');\n    }');
  });

  it('brings both chats to their end when a question or a document goes, and follows what changes their height', () => {
    expect(PREP).toContain('if (prepTurn.send({ question, conversation: [...messages, question], documentId: doc.id })) {\n      chatFollow.follow();\n      setDocPickerOpenFor(null);\n    }');
    expect(PREP).toContain('useChatFollow([messages, awaitingFirstToken, isExpanded])');
    // The tracker's card folding back gives the list its room again: the list then shows its end.
    expect(JOURNEY).toContain('useChatFollow([discoveryMessages, discoveryAwaitingFirstToken, assistantProposals.proposals, assistantProposals.notice, isDiscoverySending, isDiscoveryExpanded, discoveryTrackerExpanded, discoveryAd?.slotKey])');
  });

  it('says what happened to a card under the answer the card belonged to, and at the end only for a card whose answer is gone', () => {
    expect(JOURNEY).toContain('{!isUser && assistantProposals.notice?.messageId === msg.id && <ProposalNoticeLine notice={assistantProposals.notice} />}');
    expect(JOURNEY).toContain('{!discoveryMessages.some((msg) => msg.id === assistantProposals.notice?.messageId) && <ProposalNoticeLine notice={assistantProposals.notice} />}');
  });

  it('sends nothing while the conversation could not be read', () => {
    expect(JOURNEY).toContain('sendDisabled={isDiscoverySending || discoveryTurn.loadFailed || !discoveryInput.trim()}');
    expect(PREP).toContain('sendDisabled={isSendingMessage || prepTurn.loadFailed || !inputMessage.trim()}');
    expect(JOURNEY).toContain('failure={discoveryTurn.loadFailed ? CONVERSATION_LOAD_FAILURE : discoveryTurn.failure}');
    expect(PREP).toContain('failure={prepTurn.loadFailed ? CONVERSATION_LOAD_FAILURE : prepTurn.failure}');
  });
});

describe('the Painel de Viagem chat', () => {
  it('reads its conversation apart from the page’s data, so a slow assistant never holds the page', () => {
    expect(pageDataRead(JOURNEY)).toContain("from('journey_profiles')");
    expect(pageDataRead(JOURNEY)).not.toMatch(/loadDiscovery|getJourneyConversation/);
    expect(JOURNEY).toContain('if (!options.silent) void loadDiscoveryConversation();');
  });

  it('takes the plan changes of a failed attempt back with it, and answers through /api/chat only where v2 is off', () => {
    expect(KEEPALIVE).toContain('proposals: assistantProposals,');
    expect(KEEPALIVE).toContain('persistJourneyDiscoveryMessage');
    expect(KEEPALIVE).not.toMatch(/supabase\.(from|rpc)\(/);
    expect(JOURNEY).toContain('registerJourneyPanfiloAfterAnswer');
  });
});

describe('the interview simulation', () => {
  it('writes no transcript per message under v2: only the legacy path keeps one, after the answer', () => {
    expect(PREP).toContain("afterAnswer: (final): Promise<void> => (prepTurn.engineRef.current === 'legacy' ? persistInterviewChat(final) : Promise.resolve()),");
    const send = PREP.slice(PREP.indexOf('const handleSendMessage = () => {'), PREP.indexOf('const handleDocumentSelected = '));
    expect(send).not.toContain('persistInterviewChat');
  });

  it('hands a document over as a turn like any other, and nothing else can be sent meanwhile', () => {
    expect(PREP).toContain('prepTurn.send({ question, conversation: [...messages, question], documentId: doc.id })');
    expect(PREP).toContain('const isSendingMessage = prepTurn.sending;');
    // The text box and the document picker are both closed while either kind of turn runs.
    // The document picker's two buttons, and the composer's field (PanfiloComposer disables it while sending).
    expect(PREP.match(/disabled=\{isSendingMessage\}/g)).toHaveLength(2);
    expect(PREP).toContain('sending={isSendingMessage}');
    // `locked` is `sending || disabled`: a turn under way closes the field, and so does a chat that is not there yet.
    const composer = readSource('src/panfiloChat/PanfiloChatParts.tsx');
    expect(composer).toContain('const locked = sending || disabled;');
    expect(composer).toContain('disabled={locked}');
  });
});
