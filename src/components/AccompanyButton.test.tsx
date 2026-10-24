// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Acompanhar is a toggle (the owner, 2026-10-24): one tap accompanies, the next stops — no menu in
 * between — and while you accompany the person, the person in the button is blue. The relationship
 * hook is a recorder here; its own optimistic path has its own tests.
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

const draw = (appearance: 'pill' | 'contact') =>
  act(() => root.render(<AccompanyButton userId="person" userName="Ana Silva" appearance={appearance} />));
const button = () => host.querySelector('button')!;

describe('AccompanyButton', () => {
  for (const appearance of ['contact', 'pill'] as const) {
    it(`${appearance}: one tap accompanies, the next stops, with no menu in between`, async () => {
      draw(appearance);
      expect(button().getAttribute('aria-pressed')).toBe('false');
      expect(button().getAttribute('aria-label')).toBe('accompany Ana Silva');
      await act(async () => button().click());
      expect(rel.accompany).toHaveBeenCalledTimes(1);
      expect(rel.unaccompany).not.toHaveBeenCalled();

      rel.isAccompanying = true;
      draw(appearance);
      expect(button().getAttribute('aria-pressed')).toBe('true');
      expect(button().getAttribute('aria-label')).toBe('stopAccompanying Ana Silva');
      await act(async () => button().click());
      expect(rel.unaccompany).toHaveBeenCalledTimes(1);
      expect(rel.accompany).toHaveBeenCalledTimes(1);
      expect(host.querySelector('[role="menu"]')).toBeNull();
      expect(host.querySelectorAll('button')).toHaveLength(1);
    });
  }

  it('contact: the circle is marked on while you accompany, and back to plain when you stop', () => {
    draw('contact');
    expect(button().className).toBe('contact-profile-action ui-liquid');
    rel.isAccompanying = true;
    draw('contact');
    expect(button().className).toBe('contact-profile-action ui-liquid contact-profile-action--on');
    rel.isAccompanying = false;
    draw('contact');
    expect(button().className).toBe('contact-profile-action ui-liquid');
    // The mark paints the person blue, over the daylight rule that inks every circle's symbol.
    const css = readSource('src/components/contactProfile.css');
    expect(css).toContain('.contact-profile-action--on .contact-profile-action-icon svg {\n  color: var(--color-accent) !important;\n}');
  });

  it('pill: the person is blue while you accompany, and takes the pill\'s colour when you stop', () => {
    draw('pill');
    expect(button().querySelector('svg')!.getAttribute('class')).not.toContain('text-accent');
    rel.isAccompanying = true;
    draw('pill');
    expect(button().querySelector('svg')!.getAttribute('class')).toContain('text-accent');
  });

  it('ignores a tap while a change is on its way, and says in red when one fails', async () => {
    rel.busy = true;
    draw('contact');
    expect(button().disabled).toBe(true);
    await act(async () => button().click());
    expect(rel.accompany).not.toHaveBeenCalled();

    rel.busy = false;
    rel.accompany.mockRejectedValueOnce(new Error('network'));
    draw('contact');
    await act(async () => button().click());
    expect(toasts).toEqual([['recSaveFailed', 'error']]);
  });
});
