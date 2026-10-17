// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Switch } from './Switch';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: ReturnType<typeof createRoot> | undefined;
let host: HTMLDivElement | undefined;

function render(props: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(React.createElement(Switch, props)));
  return host.querySelector<HTMLButtonElement>('button')!;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

describe('Switch', () => {
  it('is a labelled switch whose state is aria-checked', () => {
    const on = render({ checked: true, onChange: () => {}, label: 'Mentoria' });
    expect(on.getAttribute('role')).toBe('switch');
    expect(on.getAttribute('aria-checked')).toBe('true');
    expect(on.getAttribute('aria-label')).toBe('Mentoria');
    expect(on.className).toContain('bg-accent');
  });

  it('shows the off state with the border track and the knob on the left', () => {
    const off = render({ checked: false, onChange: () => {}, label: 'Mentoria' });
    expect(off.getAttribute('aria-checked')).toBe('false');
    expect(off.className).toContain('bg-border');
    expect(off.querySelector('span')!.className).toContain('left-1');
  });

  it('reports the next state and leaves the switch to its parent', () => {
    const onChange = vi.fn();
    const button = render({ checked: false, onChange, label: 'Mentoria' });
    act(() => button.click());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(true);
    // Controlled: the state is still the parent's, so a second click reports the same next state.
    expect(button.getAttribute('aria-checked')).toBe('false');
    act(() => button.click());
    expect(onChange).toHaveBeenLastCalledWith(true);
  });

  it('reports false when a switch that is on is turned off', () => {
    const onChange = vi.fn();
    const button = render({ checked: true, onChange, label: 'Mentoria' });
    act(() => button.click());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it('does not respond while disabled', () => {
    const onChange = vi.fn();
    const button = render({ checked: false, onChange, label: 'Mentoria', disabled: true });
    expect(button.disabled).toBe(true);
    act(() => button.click());
    expect(onChange).not.toHaveBeenCalled();
  });
});
