// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Acompanhar is a toggle (the owner, 2026-10-24): one tap accompanies, the next stops — no menu in
 * between — and while you accompany the person, the person in the button is blue. (On a profile
 * the avatar itself is the button: ContactProfileHeader's tests.) The relationship hook is a
 * recorder here; its own optimistic path has its own tests.
 */
const rel = vi.hoisted(() => ({
  isAccompanying: false,
  busy: false,
  accompany: vi.fn(async () => {}),
  unaccompany: vi.fn(async () => {}),
}));
const toasts = vi.hoisted(() => [] as Array<[string, string]>);
vi.mock('../hooks/useAccompanyRelationship', () => ({ useAccompanyRelationship: () => rel }));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'viewer' } } }) }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock('../lib/ToastContext', () => ({ useToast: () => ({ addToast: (message: string, kind: string) => toasts.push([message, kind]) }) }));

import { AccompanyButton } from './AccompanyButton';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  rel.isAccompanying = false;
  rel.busy = false;
  rel.accompany.mockReset().mockResolvedValue(undefined);
  rel.unaccompany.mockReset().mockResolvedValue(undefined);
  toasts.length = 0;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const draw = () => act(() => root.render(<AccompanyButton userId="person" userName="Ana Silva" />));
const button = () => host.querySelector('button')!;

describe('AccompanyButton', () => {
  it('one tap accompanies, the next stops, with no menu in between', async () => {
    draw();
    expect(button().getAttribute('aria-pressed')).toBe('false');
    expect(button().getAttribute('aria-label')).toBe('accompany Ana Silva');
    await act(async () => button().click());
    expect(rel.accompany).toHaveBeenCalledTimes(1);
    expect(rel.unaccompany).not.toHaveBeenCalled();

    rel.isAccompanying = true;
    draw();
    expect(button().getAttribute('aria-pressed')).toBe('true');
    expect(button().getAttribute('aria-label')).toBe('stopAccompanying Ana Silva');
    await act(async () => button().click());
    expect(rel.unaccompany).toHaveBeenCalledTimes(1);
    expect(rel.accompany).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="menu"]')).toBeNull();
    expect(host.querySelectorAll('button')).toHaveLength(1);
  });

  it('the person is blue while you accompany, and takes the pill\'s colour when you stop', () => {
    draw();
    expect(button().querySelector('svg')!.getAttribute('class')).not.toContain('text-accent');
    rel.isAccompanying = true;
    draw();
    expect(button().querySelector('svg')!.getAttribute('class')).toContain('text-accent');
  });

  it('ignores a tap while a change is on its way, and says in red when one fails', async () => {
    rel.busy = true;
    draw();
    expect(button().disabled).toBe(true);
    await act(async () => button().click());
    expect(rel.accompany).not.toHaveBeenCalled();

    rel.busy = false;
    rel.accompany.mockRejectedValueOnce(new Error('network'));
    draw();
    await act(async () => button().click());
    expect(toasts).toEqual([['recSaveFailed', 'error']]);
  });
});
