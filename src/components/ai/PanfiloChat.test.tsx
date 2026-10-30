// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../PanfiloAvatar', () => ({ PanfiloAvatar: () => <span data-testid="panfilo-avatar" /> }));

import { PanfiloChatHeader, PanfiloComposer, PanfiloMessageActions, plainAnswerText } from './PanfiloChat';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (node: React.ReactNode) => act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));

describe('the header: back, the name, the status and "…"', () => {
  it('goes back, shows a spinner while Panfilo.ai writes, and keeps the rest under "…"', () => {
    const onBack = vi.fn();
    const restart = vi.fn();
    render(<PanfiloChatHeader title="Panfilo.ai" subtitle="Painel de Viagem" busy onBack={onBack} backLabel="close" menuLabel="moreOptions" floating
      menuItems={[{ key: 'restart', label: 'restartConversation', icon: null, onSelect: restart }]} />);
    expect(host.querySelector('.pf-header-name')?.textContent).toBe('Panfilo.ai');
    expect(host.querySelector('.pf-header-subtitle')?.textContent).toBe('Painel de Viagem');
    expect(host.querySelector('.pf-round--busy .pf-spin')).not.toBeNull();
    act(() => (host.querySelector('[aria-label="close"]') as HTMLButtonElement).click());
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="menu"]')).toBeNull();
    act(() => (host.querySelector('[aria-label="moreOptions"]') as HTMLButtonElement).click());
    act(() => (host.querySelector('[role="menu"] button') as HTMLButtonElement).click());
    expect(restart).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="menu"]')).toBeNull();
  });
});

describe('the composer: the text on top, "+", the Panfilo.ai pill, dictation and send under it', () => {
  it('sends with the button or Enter, never when sending is not allowed, and shows the blue status line', () => {
    const onSend = vi.fn();
    const props = { value: 'Olá', onChange: vi.fn(), onSend, sending: false, placeholder: 'Pergunta…', status: null, plusItems: [], usage: null, safeAreaBottom: false };
    render(<PanfiloComposer {...props} sendDisabled={false} />);
    act(() => (host.querySelector('.pf-send') as HTMLButtonElement).click());
    const field = host.querySelector('textarea')!;
    act(() => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(onSend).toHaveBeenCalledTimes(2);
    expect(host.querySelector('.pf-model-name')?.textContent).toBe('Panfilo.ai');
    expect(host.querySelector('[aria-label="moreOptions"]')).toBeNull();

    render(<PanfiloComposer {...props} sendDisabled sending status="panfiloWritingStatus" plusItems={[{ key: 'b', label: 'relocBriefingButton', icon: null, onSelect: vi.fn() }]} />);
    expect((host.querySelector('.pf-send') as HTMLButtonElement).disabled).toBe(true);
    act(() => { host.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(onSend).toHaveBeenCalledTimes(2);
    expect(host.querySelector('.pf-status')?.textContent).toBe('panfiloWritingStatus');
    expect(host.querySelector('[aria-label="moreOptions"]')).not.toBeNull();
  });
});

describe('under each answer: copy, read aloud, star', () => {
  it('copies the words without their Markdown, and stars the answer', async () => {
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    const onToggleStar = vi.fn();
    render(<PanfiloMessageActions id="m1" text={'**Ou seja**, ao longo do dia. Veja [o guia](/countries/pt).'} starred={false} onToggleStar={onToggleStar} />);
    await act(async () => { (host.querySelector('[aria-label="panfiloCopy"]') as HTMLButtonElement).click(); });
    expect(writeText).toHaveBeenCalledWith('Ou seja, ao longo do dia. Veja o guia.');
    expect(host.querySelector('[aria-label="panfiloCopied"]')).not.toBeNull();
    act(() => (host.querySelector('[aria-label="starMessage"]') as HTMLButtonElement).click());
    expect(onToggleStar).toHaveBeenCalledTimes(1);
  });

  it('plain text drops headings, lists and code', () => {
    expect(plainAnswerText('## Passos\n- **Visto** primeiro\n```js\nx\n```\nFim')).toBe('Passos\nVisto primeiro\n \nFim');
  });
});
