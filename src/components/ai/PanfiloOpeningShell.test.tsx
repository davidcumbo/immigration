// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../PanfiloAvatar', () => ({ PanfiloAvatar: () => <span data-testid="avatar" /> }));

import { PanfiloOpeningShell } from './PanfiloOpeningShell';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onBack = vi.fn();
beforeEach(() => {
  onBack.mockClear();
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe('the chat\'s frame drawn while the Painel de Viagem is still reading', () => {
  it('is the real chat\'s full-screen frame: header, message area and input, with Back', () => {
    act(() => root.render(<MemoryRouter><PanfiloOpeningShell message={null} placeholder="Escreve a tua resposta" onBack={onBack} /></MemoryRouter>));
    const shell = host.querySelector('[data-testid="panfilo-opening"]')!;
    expect(shell.className).toContain('pf-fullscreen');
    expect(shell.querySelector('.pf-header--floating .pf-header-name')?.textContent).toBe('Panfilo.ai');
    expect(shell.querySelector('.panfilo-chat')).not.toBeNull();
    expect(shell.querySelector('.pf-composer textarea')).not.toBeNull();
    act(() => (shell.querySelector('.pf-header-start button') as HTMLButtonElement).click());
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('shows what the member has just written as their message, as plain text, and nothing else', () => {
    act(() => root.render(<MemoryRouter><PanfiloOpeningShell message={'Quero emigrar <b>já</b>'} placeholder="Escreve a tua resposta" onBack={onBack} /></MemoryRouter>));
    const bubble = host.querySelector('.panfilo-chat .pf-question')!;
    expect(bubble.textContent).toBe('Quero emigrar <b>já</b>');
    expect(bubble.querySelector('b')).toBeNull();
    expect(host.querySelectorAll('.panfilo-chat .pf-question')).toHaveLength(1);
  });

  it('shows no message when the member only tapped Panfilo.ai, and the input cannot be used until the real chat is there', () => {
    act(() => root.render(<MemoryRouter><PanfiloOpeningShell message={null} placeholder="Escreve a tua resposta" onBack={onBack} /></MemoryRouter>));
    expect(host.querySelector('.panfilo-chat .pf-question')).toBeNull();
    expect((host.querySelector('.pf-composer textarea') as HTMLTextAreaElement).disabled).toBe(true);
    expect((host.querySelector('button.pf-send') as HTMLButtonElement).disabled).toBe(true);
    // Nothing is on its way, so the send button does not spin; and the field says what the chat's own will say.
    expect(host.querySelector('button.pf-send .pf-spin')).toBeNull();
    expect((host.querySelector('.pf-composer textarea') as HTMLTextAreaElement).placeholder).toBe('Escreve a tua resposta');
  });

  it('spins on the send button only while a message is on its way', () => {
    act(() => root.render(<MemoryRouter><PanfiloOpeningShell message="Olá" placeholder="Escreve a tua resposta" onBack={onBack} /></MemoryRouter>));
    expect(host.querySelector('button.pf-send .pf-spin')).not.toBeNull();
  });
});
