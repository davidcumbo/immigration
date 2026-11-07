import { useSyncExternalStore } from 'react';
import type { SavedItemRef } from './savedItems';

/**
 * The "Guardado · Guardar na coleção" save prompt: saving anything raises a short
 * snackbar, and its action opens the collection chooser ("Guardar em") for that item.
 *
 * A module store rather than a context, so any save button — the feed card, a Short, a job, a
 * stay — can raise it with one call and no provider threading. SaveToCollectionHost (mounted
 * once in App) is the only reader.
 */

export interface SavePromptState {
  ref: SavedItemRef;
  /** 'snackbar' after a save; 'sheet' when the sheet is asked for directly. */
  mode: 'snackbar' | 'sheet';
  /** Bumps on every raise, so saving a second item restarts the snackbar's timer. */
  seq: number;
}

let state: SavePromptState | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

/** Call after a successful save. */
export function promptSaveToCollection(ref: SavedItemRef) {
  state = { ref, mode: 'snackbar', seq: ++seq };
  emit();
}

/** Opens the "Guardar em" sheet straight away. */
export function openSaveToCollection(ref: SavedItemRef) {
  state = { ref, mode: 'sheet', seq: ++seq };
  emit();
}

/** Closes whatever is showing — or only when it is about `ref` (an un-save of that item). */
export function dismissSavePrompt(ref?: SavedItemRef) {
  if (!state) return;
  if (ref && (state.ref.type !== ref.type || state.ref.targetId !== ref.targetId)) return;
  state = null;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The current prompt, outside React (the hook below is the React view of the same value). */
export function getSavePrompt(): SavePromptState | null {
  return state;
}

export function useSavePrompt(): SavePromptState | null {
  return useSyncExternalStore(subscribe, getSavePrompt, getSavePrompt);
}
