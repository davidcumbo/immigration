// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));

import { askBeforeDevice } from '../lib/permissionAsk';
import { PermissionAskDialog } from './PermissionAskDialog';

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const settle = async () => { for (let i = 0; i < 4; i += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('navigator', { ...navigator, permissions: { query: async () => ({ state: 'prompt' }) } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<PermissionAskDialog />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('the HIMMIH TRIP question', () => {
  it('shows the logo, the name under it, what is asked and why, then lets the browser confirm', async () => {
    let answer: Promise<boolean> | null = null;
    await act(async () => { answer = askBeforeDevice('microphone'); });
    await settle();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.querySelector('img.permission-ask-logo')).not.toBeNull();
    expect(dialog.querySelector('.permission-ask-brand')?.textContent).toBe('HIMMIH TRIP');
    expect(dialog.querySelector('h2')?.textContent).toBe('permAskMicrophone');
    expect(dialog.textContent).toContain('permMicrophoneDesc');
    expect(dialog.textContent).not.toContain('immitrip.com');
    const go = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'permAskContinue') as HTMLButtonElement;
    await act(async () => { go.click(); });
    expect(await answer).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('"Agora não" closes it and the feature does not ask the browser', async () => {
    let answer: Promise<boolean> | null = null;
    await act(async () => { answer = askBeforeDevice('geolocation'); });
    await settle();
    const later = Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) => b.textContent === 'permAskNotNow') as HTMLButtonElement;
    await act(async () => { later.click(); });
    expect(await answer).toBe(false);
  });
});
