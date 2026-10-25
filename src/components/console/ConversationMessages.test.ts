// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'en' }) }));

import { ConversationMessages, type ConversationMessage } from './ConversationMessages';

const PERSON = { id: 'u1', full_name: 'Ana Ferreira' };
const MESSAGES: ConversationMessage[] = [
  { id: 'm1', sender_id: 'u1', message: 'Preciso de ajuda com o visto.', created_at: '2026-10-25T09:00:00Z' },
  { id: 'm2', sender_id: 'staff', message: 'Claro, diga-nos o país.', reply_to_id: 'm1', created_at: '2026-10-25T09:05:00Z' },
];

let host: HTMLDivElement;
let root: Root;
function render(onReply?: (message: ConversationMessage) => void) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(createElement(ConversationMessages, { messages: MESSAGES, person: PERSON, onReply })));
  return host;
}
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('a support conversation', () => {
  it('draws the team in ink and the person on a tile, a reply quoting what it answers', () => {
    const view = render();
    const bubbles = [...view.querySelectorAll('.dash-bubble')];
    expect(bubbles.map((bubble) => bubble.classList.contains('dash-bubble--mine'))).toEqual([false, true]);
    expect(bubbles[0].textContent).toContain('Ana Ferreira');
    expect(bubbles[1].textContent).toContain('teamLabel');
    expect(bubbles[1].querySelector('.dash-bubble-quote')?.textContent).toContain('Preciso de ajuda');
  });

  it('offers a reply only where a composer can take it', () => {
    expect(render().querySelectorAll('button').length).toBe(0);
    act(() => root.unmount());
    const onReply = vi.fn();
    const view = render(onReply);
    act(() => [...view.querySelectorAll('button')].find((button) => button.textContent === 'reply')?.click());
    expect(onReply).toHaveBeenCalledWith(MESSAGES[0]);
  });
});
