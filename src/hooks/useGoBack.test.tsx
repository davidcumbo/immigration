// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { useGoBack } from './useGoBack';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let seen = { path: '', type: '' };
function Page({ fallback, replace }: { fallback: string; replace?: boolean }) {
  const goBack = useGoBack(fallback, { replace });
  const location = useLocation();
  const type = useNavigationType();
  seen = { path: location.pathname, type };
  return <button type="button" onClick={goBack}>Back</button>;
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
// BrowserRouter writes the step it is on into history.state.idx; MemoryRouter does not, so the
// tests state it the way the browser would have.
function mount(entries: string[], index: number, fallback: string, replace?: boolean) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<MemoryRouter initialEntries={entries} initialIndex={index}><Page fallback={fallback} replace={replace} /></MemoryRouter>));
}
function pressBack() {
  act(() => host!.querySelector('button')!.click());
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  window.history.replaceState(null, '');
});

describe('useGoBack', () => {
  it('steps back through the app history when there is some, so the page left keeps its place', () => {
    window.history.replaceState({ idx: 1 }, '');
    mount(['/market', '/market/category/tenis_sapatilhas'], 1, '/market');
    pressBack();
    expect(seen).toEqual({ path: '/market', type: 'POP' });
  });

  it('with replace, a page opened from a link gives its place to the fallback, so Back cannot bounce between the two', () => {
    window.history.replaceState({ idx: 0 }, '');
    mount(['/market/aaaaaaaa-0000-4000-8000-000000000001'], 0, '/market/category/tenis_sapatilhas', true);
    pressBack();
    expect(seen).toEqual({ path: '/market/category/tenis_sapatilhas', type: 'REPLACE' });
  });

  it('without it, the fallback is a new step, as Guardados has always done', () => {
    window.history.replaceState({ idx: 0 }, '');
    mount(['/saved/cart'], 0, '/saved');
    pressBack();
    expect(seen).toEqual({ path: '/saved', type: 'PUSH' });
  });
});
