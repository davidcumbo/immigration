import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/** What surrounds the Messages thread: the platform's dialogs and states, never the browser's. */
const PAGE = readSource('src/pages/MessagesPage.tsx');
const CSS = readSource('src/pages/messagesIos.css');

describe('the Messages surfaces around the thread', () => {
  it('asks before deleting a conversation in the platform\'s dialog, never the browser\'s confirm()', () => {
    expect(PAGE).not.toMatch(/(^|[^.\w])confirm\(/m);
    expect(PAGE).toContain('<ConfirmDialog');
    expect(PAGE).toContain('onClick={(event) => { event.stopPropagation(); setPendingDelete(conv.id); }}');
    expect(PAGE).toContain('onDeleteConversation={() => setPendingDelete(selectedConv.id)}');
    // The deletion itself runs only once the reader has said yes.
    expect(PAGE).toContain('await deleteConversation(pendingDelete);');
  });

  it('says "nothing open" with the platform\'s empty state', () => {
    expect(PAGE).toContain('<UiEmptyState');
  });

  it('keeps no component nobody renders, and no emoji in the interface', () => {
    expect(PAGE).not.toContain('AccommodationPreview');
    expect(PAGE).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });

  it('opens the same bubble focus menu as group chat, including the reaction pill on DMs', () => {
    expect(PAGE).toContain('ChatBubbleFocusMenu');
    expect(PAGE).toContain('imsg-line--focus');
    expect(PAGE).toContain('imsg-bubble-reply');
    expect(PAGE).toContain('imsg-bubble-time');
    expect(PAGE).toContain('data-message-id');
    expect(PAGE).not.toContain('imsg-actions imsg-glass');
    // Reaction payload lives in quickReactions — the page only imports MESSAGE_REACTIONS.
    expect(PAGE).toContain('MESSAGE_REACTIONS');
    expect(PAGE).toContain('reactDirect');
    expect(PAGE).toContain('direct_message_reactions');
    expect(PAGE).toContain('imsg-reactions');
  });

  it('draws edit mode\'s delete control without a red fill (red is for error text, icon and border only)', () => {
    const control = /\.imsg-delete \{[^}]*\}/.exec(CSS)![0];
    expect(control).not.toContain('--imsg-danger');
    expect(control).not.toMatch(/background:\s*(?:#f|red)/i);
  });
});
