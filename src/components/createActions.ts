import type { LucideIcon } from 'lucide-react';
import { FileText, Image as ImageIcon, Route } from 'lucide-react';

/**
 * What the "+" creates — ONE list for the Feed bar's own "+" and the platform menu's (the owner,
 * 2026-11-07: the menu's "+" opens "as mesmas funcionalidades" in place). The Feed owns the composers
 * (a story, a post, Panfilo's journey box), so a "+" pressed anywhere else asks the Feed to perform the
 * action: an event for a mounted Feed, and a flag for a Feed that mounts right after (the menu may
 * fire from another route and send the reader Home first).
 */
export type CreateAction = 'story' | 'post' | 'journey';

export const CREATE_ACTIONS: ReadonlyArray<{ id: CreateAction; icon: LucideIcon; key: string; fallback: string }> = [
  { id: 'story', icon: ImageIcon, key: 'postStoryBtn', fallback: 'Postar Story' },
  { id: 'post', icon: FileText, key: 'createPost', fallback: 'Criar Publicação' },
  // Panfilo.ai's box, as the Feed draws it (PanfiloStartBox: the same glyph and words).
  { id: 'journey', icon: Route, key: 'feedOrganizeJourney', fallback: 'Organizar o meu processo de viagem' },
];

const FLAG = 'open_create_action';
const EVENT = 'open_create_action';
const isAction = (v: unknown): v is CreateAction => CREATE_ACTIONS.some((a) => a.id === v);

/** Asks the Feed to perform `action` — now if it is mounted, on mount otherwise. */
export function requestCreate(action: CreateAction): void {
  sessionStorage.setItem(FLAG, action);
  window.dispatchEvent(new CustomEvent(EVENT, { detail: action }));
}

/** The Feed's side: performs a pending request at once, then every later one. Returns the unsubscriber. */
export function onCreateRequested(perform: (action: CreateAction) => void): () => void {
  const take = (action: unknown) => {
    sessionStorage.removeItem(FLAG);
    if (isAction(action)) perform(action);
  };
  const pending = sessionStorage.getItem(FLAG);
  if (pending) take(pending);
  const onEvent = (e: Event) => take((e as CustomEvent<CreateAction>).detail);
  window.addEventListener(EVENT, onEvent);
  return () => window.removeEventListener(EVENT, onEvent);
}
