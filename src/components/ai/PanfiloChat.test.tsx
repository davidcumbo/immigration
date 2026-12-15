// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('../PanfiloAvatar', () => ({ PanfiloAvatar: () => <span data-testid="panfilo-avatar" /> }));
// The shared chat (src/panfiloChat) draws the same portrait through its own component.
vi.mock('../../panfiloChat/PanfiloFace', () => ({ PanfiloFace: () => <span data-testid="panfilo-avatar" /> }));
// The one-click credits have their own tests (PanfiloQuickAdd.test.tsx); here only WHERE the composer puts them matters.
vi.mock('./PanfiloQuickAdd', () => ({ PanfiloQuickAdd: () => <span data-testid="quick-add" /> }));

import { PanfiloAnswerHeader, PanfiloChatHeader, PanfiloComposer, PanfiloMessageActions, plainAnswerText } from './PanfiloChat';
import { readSource } from '../../test/readSource';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });
const render = (node: React.ReactNode) => act(() => root.render(<MemoryRouter>{node}</MemoryRouter>));

describe('the header: back, the name, the status and "…"', () => {
  it('goes back, shows a spinner while Panfilo.ai writes, and keeps the rest under "…"', () => {
    const onBack = vi.fn();
    const onMenu = vi.fn();
    const restart = vi.fn();
    render(<PanfiloChatHeader title="Panfilo.ai" subtitle="Painel de Viagem" busy onBack={onBack} backLabel="close" onMenu={onMenu} menuOpenLabel="open-menu" menuLabel="moreOptions" floating
      menuItems={[{ key: 'restart', label: 'restartConversation', icon: null, onSelect: restart }]} />);
    expect(host.querySelector('.pf-header-name')?.textContent).toBe('Panfilo.ai');
    expect(host.querySelector('.pf-header-subtitle')?.textContent).toBe('Painel de Viagem');
    expect(host.querySelector('.pf-round--busy .pf-spin')).not.toBeNull();
    act(() => (host.querySelector('[aria-label="close"]') as HTMLButtonElement).click());
    expect(onBack).toHaveBeenCalledTimes(1);
    act(() => (host.querySelector('[aria-label="open-menu"]') as HTMLButtonElement).click());
    expect(onMenu).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="menu"]')).toBeNull();
    act(() => (host.querySelector('[aria-label="moreOptions"]') as HTMLButtonElement).click());
    act(() => (host.querySelector('[role="menu"] button') as HTMLButtonElement).click());
    expect(restart).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="menu"]')).toBeNull();
  });
});

describe('the header keeps the name in the centre, with or without back', () => {
  it('without back, the left column is still there, so the name does not move', () => {
    render(<PanfiloChatHeader title="Panfilo.ai" busy={false} backLabel="minimize" menuLabel="moreOptions" floating={false} menuItems={[]} />);
    const columns = Array.from(host.querySelector('.pf-header')!.children);
    expect(columns.map((column) => column.className.split(' ')[0])).toEqual(['pf-header-start', 'pf-header-title', 'pf-header-side']);
    expect(host.querySelector('[aria-label="minimize"]')).toBeNull();
    const guide = host.querySelector('a[href="/panfilo"]');
    expect(guide?.querySelector('[data-testid="panfilo-avatar"]')).not.toBeNull();
    expect(readSource('src/panfiloChat/panfiloChat.css')).toContain('grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)');
  });
});

describe('each answer under Panfilo.ai\'s avatar and name', () => {
  it('shows the avatar and the name of who answers', () => {
    render(<PanfiloAnswerHeader name="Agente Consular" />);
    expect(host.querySelector('.pf-answer-head [data-testid="panfilo-avatar"]')).not.toBeNull();
    expect(host.querySelector('.pf-answer-name')?.textContent).toBe('Agente Consular');
  });
});

describe('the composer: the text on top, dictation and send under it — no "+", no AI-allowance figure', () => {
  it('sends with the button, Enter changes line, and it never sends when sending is not allowed', () => {
    const onSend = vi.fn();
    const props = { value: 'Olá', onChange: vi.fn(), onSend, sending: false, placeholder: 'Pergunta…', status: null, safeAreaBottom: false };
    render(<PanfiloComposer {...props} sendDisabled={false} />);
    act(() => (host.querySelector('.pf-send') as HTMLButtonElement).click());
    const field = host.querySelector('textarea')!;
    act(() => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.pf-composer [aria-label="moreOptions"]')).toBeNull();
    // The session line is ALWAYS on the input (owner: "a barra deve aparecer sempre"): empty while the usage is unknown, never a figure.
    expect(host.querySelector('.pf-composer a.pf-usage[href="/credits"] [role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0');
    expect((host.querySelector('.pf-usage-fill') as HTMLElement).style.width).toBe('0%');
    expect(host.querySelector('.pf-composer')?.textContent).not.toMatch(/%/);

    render(<PanfiloComposer {...props} sendDisabled sending status="panfiloWritingStatus" />);
    expect((host.querySelector('.pf-send') as HTMLButtonElement).disabled).toBe(true);
    act(() => { host.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.pf-status')?.textContent).toBe('panfiloWritingStatus');
  });

  it('draws the current session\'s usage line from the left edge to the microphone, blue turning red as it fills', () => {
    Object.assign(window, { webkitSpeechRecognition: class {} });
    const usageAt = (session: number, week: number) => ({
      plan: { id: 'p' }, session: { used: 0, limit: 20, remaining: 0, percent: session, resets_at: null },
      week: { used: 0, limit: 100, remaining: 0, percent: week, resets_at: null }, credits: { balance: 0 },
    }) as never;
    const draw = (usage: never) => render(<PanfiloComposer value="" onChange={vi.fn()} onSend={vi.fn()} sending={false} sendDisabled placeholder="…" status={null} usage={usage} safeAreaBottom={false} />);

    draw(usageAt(15, 90));
    // (The one-click credits sit in this row too, absolutely placed — their own test; the line, the microphone and send are what counts here.)
    const row = Array.from(host.querySelector('.pf-composer-row')!.children).filter((child) => child.getAttribute('data-testid') !== 'quick-add').map((child) => child.className.split(' ')[0]);
    expect(row[0]).toBe('pf-usage');
    expect(host.querySelector('.pf-composer-actions .pf-send')).not.toBeNull();
    act(() => (host.querySelector('.pf-send') as HTMLButtonElement).click());
    expect(host.querySelector('.pf-composer')?.getAttribute('data-audio')).toBe('true');
    expect(host.querySelector('.pf-audio')).not.toBeNull();
    expect(host.querySelector('.pf-usage [role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('15');
    const fill = host.querySelector('.pf-usage-fill') as HTMLElement;
    expect(fill.style.width).toBe('15%');
    expect(fill.getAttribute('style')).toContain('color-mix(in srgb, var(--color-error) 15%, #1d9bf0)');
    expect(host.querySelector('.pf-usage')?.getAttribute('href')).toBe('/credits');
    expect(host.querySelector('.pf-composer-row')?.textContent).not.toMatch(/%/);

    draw(usageAt(90, 10));
    expect((host.querySelector('.pf-usage-fill') as HTMLElement).getAttribute('style')).toContain('var(--color-error) 90%');
    expect(readSource('src/panfiloChat/panfiloChat.css')).toMatch(/\.pf-usage \{[^}]*flex: 1 1 auto;[^}]*margin-left: -8px;/);
    delete (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition;
  });

  it('draws the empty track in the quiet text colour, so the line is seen at 0 % — not in the hairline border colour', () => {
    const css = readSource('src/panfiloChat/panfiloChat.css');
    const track = css.split('\n').find((line) => line.startsWith('.pf-usage-track {')) ?? '';
    expect(track).toContain('background: color-mix(in srgb, var(--color-muted-foreground) 75%, transparent);');
    expect(track).not.toContain('var(--color-border)');
  });

  it('keeps the session line on the input for an account with no plan, and for a snapshot with no session — the Home box alone shows the name there', () => {
    const base = { value: '', onChange: vi.fn(), onSend: vi.fn(), sending: false, sendDisabled: true, placeholder: '…', status: null, safeAreaBottom: false };
    render(<PanfiloComposer {...base} usage={{ plan: null, session: null, credits: { balance: 0 } } as never} />);
    expect(host.querySelector('.pf-composer-row .pf-usage')).not.toBeNull();
    expect(host.querySelector('.pf-identity')).toBeNull();
    render(<PanfiloComposer {...base} usage={{ plan: { id: 'p' }, session: null } as never} />);
    expect(host.querySelector('.pf-usage [role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0');
    render(<PanfiloComposer {...base} identity />);
    expect(host.querySelector('.pf-identity-name')?.textContent).toBe('Panfilo.ai');
    expect(host.querySelector('.pf-usage')).toBeNull();
  });

  it('puts the one-click credits INSIDE the row, in the free space under the session line — the box gets no extra row, so it never grows', () => {
    render(<PanfiloComposer value="" onChange={vi.fn()} onSend={vi.fn()} sending={false} sendDisabled placeholder="…" status={null} safeAreaBottom={false} />);
    const box = host.querySelector('.pf-composer')!;
    expect(Array.from(box.children).map((child) => child.className.split(' ')[0])).toEqual(['pf-composer-field', 'pf-composer-row']);
    expect(host.querySelector('.pf-composer-row [data-testid="quick-add"]')).not.toBeNull();
    const css = readSource('src/panfiloChat/panfiloChat.css');
    expect(css).toMatch(/\.pf-composer-row \{ position: relative; \}/);
    expect(css).toMatch(/\.pf-quickadd \{ position: absolute; left: 0; bottom: 0;/);
  });

  it('send is the platform\'s blue with a black arrow', () => {
    expect(readSource('src/panfiloChat/panfiloChat.css')).toMatch(/\.pf-send \{[^}]*background: var\(--color-accent, #1d9bf0\); color: #000000;/);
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
