import { useCallback, useLayoutEffect, useRef, type DependencyList } from 'react';

/** How near its end a chat's list must be for new lines to keep it there. */
const FOLLOW_SLACK_PX = 48;

/**
 * Keeps a chat's message list at its newest line while an answer streams in.
 *
 * It scrolls before the browser paints: scrolled after (a plain effect), every new line was first
 * painted with the list one line short and then snapped back, and the cards under the answer
 * trembled (2026-10-25, iPhone — Safari has no scroll anchoring to hide it). It scrolls only the list,
 * never the page, and only while the member is at its end: one who scrolled up to read stays where
 * they are, and `follow()` (when they send) brings the list back to the end. A list that mounts again
 * (the tab shown again, the chat opened) starts at its end.
 *
 * `deps`: whatever makes the list grow.
 */
export function useChatFollow(deps: DependencyList) {
  const list = useRef<HTMLDivElement | null>(null);
  const following = useRef(true);
  const setList = useCallback((node: HTMLDivElement | null) => {
    list.current = node;
    if (!node) return;
    following.current = true;
    node.scrollTop = node.scrollHeight;
  }, []);
  const onScroll = useCallback(() => {
    const node = list.current;
    if (node) following.current = node.scrollHeight - node.scrollTop - node.clientHeight <= FOLLOW_SLACK_PX;
  }, []);
  const follow = useCallback(() => {
    following.current = true;
  }, []);
  useLayoutEffect(() => {
    const node = list.current;
    if (node && following.current) node.scrollTop = node.scrollHeight;
  }, deps);
  return { setList, onScroll, follow };
}
