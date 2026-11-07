/**
 * "Open this story" — from anywhere in the app, over the screen the member is on, without
 * navigating anywhere first. The publish tray's "Ver" asks for the story just published; a DM's
 * story-reply thumbnail for the story it answers. components/StoryOpenHost.tsx, mounted once by
 * the app shell, loads the story by id and shows it in the one story viewer (StoryLightbox).
 */

export interface StoryOpenRequest {
  id: string;
  /** Published a moment ago by this member: looked up again for a moment if not visible yet (lib/storyById.ts). */
  justPublished: boolean;
}

let current: StoryOpenRequest | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

export function openStory(id: string, { justPublished = false }: { justPublished?: boolean } = {}): void {
  current = { id, justPublished };
  notify();
}

export function closeStory(): void {
  if (current === null) return;
  current = null;
  notify();
}

export function getStoryOpen(): StoryOpenRequest | null {
  return current;
}

export function subscribeStoryOpen(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
