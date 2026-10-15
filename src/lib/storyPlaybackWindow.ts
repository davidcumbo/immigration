/** A small overlapping batch avoids a request per swipe and never mints the whole tray. */
export function storyPlaybackWindow<T extends { id: string }>(stories: T[], activeId: string | null): T[] {
  const index = activeId === null ? -1 : stories.findIndex(story => story.id === activeId);
  if (index < 0) return [];
  const start = Math.floor(index / 8) * 8;
  return stories.slice(start, start + 16);
}
