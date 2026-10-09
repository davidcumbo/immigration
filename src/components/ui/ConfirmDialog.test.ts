// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => (key === 'cancel' ? 'Cancelar' : key), language: 'pt' }) }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: ReturnType<typeof createRoot> | undefined;
function render(props: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(React.createElement(ConfirmDialog, {
    open: true, title: 'Sair do grupo?', message: 'Deixa de ver as conversas.', confirmLabel: 'Sair do grupo',
    destructive: true, onConfirm, onCancel, ...props,
  })));
  return { onConfirm, onCancel };
}
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; });

describe('ConfirmDialog', () => {
  it('says what happens, and starts on "Cancelar" so Enter never confirms by accident', () => {
    render();
    const dialog = document.querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('Sair do grupo?');
    expect(dialog.textContent).toContain('Deixa de ver as conversas.');
    expect(document.activeElement?.textContent).toBe('Cancelar');
  });

  it('confirms only on its own button; Escape cancels', () => {
    const { onConfirm, onCancel } = render();
    const confirm = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Sair do grupo')!;
    act(() => confirm.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('cannot be dismissed while the action runs', () => {
    const { onCancel } = render({ busy: true });
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(onCancel).not.toHaveBeenCalled();
    expect([...document.querySelectorAll('button')].every((b) => b.disabled)).toBe(true);
  });
});
