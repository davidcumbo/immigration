// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dismissSavePrompt, promptSaveToCollection } from '../../lib/savePrompt';
import { readSource } from '../../test/readSource';

/**
 * On the Shorts canvas the "Guardado" snackbar sat over the action rail's last buttons for five
 * seconds after every save (measured: the tap meant for "Mais opções" opened the collection
 * sheet). There it keeps left of the rail; everywhere else it is unchanged.
 */
vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
vi.mock('./SaveToCollectionSheet', () => ({ SaveToCollectionSheet: () => null }));
vi.mock('../../hooks/useSavedCollections', () => ({ usePrefetchSavedCollections: () => () => undefined }));

import { SaveToCollectionHost } from './SaveToCollectionHost';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: Root;

async function renderAt(path: string) {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[path]}><SaveToCollectionHost /></MemoryRouter>);
  });
  await act(async () => { promptSaveToCollection({ type: 'short', targetId: 's1' }); });
  return document.body.querySelector('.saved-snackbar')!;
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => dismissSavePrompt());
  act(() => root.unmount());
  host.remove();
});

describe('the save snackbar beside the Shorts rail', () => {
  it('keeps left of the action rail on /shorts', async () => {
    const snackbar = await renderAt('/shorts');
    expect(snackbar.classList.contains('saved-snackbar--beside-rail')).toBe(true);
  });

  it('is unchanged on every other page', async () => {
    const snackbar = await renderAt('/feed');
    expect(snackbar.classList.contains('saved-snackbar--beside-rail')).toBe(false);
  });

  it('clears the rail in the stylesheet: phone inset on the right, narrowed column from 768px', () => {
    const css = readSource('src/components/saved/saved.css');
    const phone = css.slice(css.indexOf('.saved-snackbar.saved-snackbar--beside-rail {'));
    expect(phone).toMatch(/left: 12px;\s+right: 68px;\s+width: auto;\s+margin-left: 0;/);
    expect(css).toContain('--saved-snackbar-width: min(480px, calc(100dvh * 9 / 16 - 136px), calc(100% - 24px));');
  });
});
